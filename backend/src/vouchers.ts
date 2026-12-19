import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { RULES } from './config.js';
import type { Db, Queryable } from './db.js';
import { AppError } from './db.js';
import { ownedAccount, post, systemAccount } from './ledger.js';
import { fromCents, toCents } from './money.js';

// QR token = HTH1.<voucherId>.<expiryEpochSeconds>.<signature>. Signed by the server only.
export function signToken(secret: string, voucherId: string, expEpoch: number): string {
  const body = `${voucherId}.${expEpoch}`;
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `HTH1.${body}.${sig}`;
}

export function verifyToken(secret: string, token: string): { voucherId: string; expEpoch: number } | null {
  const parts = token.trim().split('.');
  if (parts.length !== 4 || parts[0] !== 'HTH1') return null;
  const [, voucherId, exp, sig] = parts;
  const expected = createHmac('sha256', secret).update(`${voucherId}.${exp}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const expEpoch = Number(exp);
  return Number.isFinite(expEpoch) ? { voucherId, expEpoch } : null;
}

export interface PurchasedVoucher {
  voucherId: string;
  qrPayload: string;
  shortCode: string;
  expiresAt: string;
  remainingBalance: string;
}

export async function purchaseVoucher(
  db: Db,
  secret: string,
  userId: string,
  offerId: string,
  now = new Date(),
): Promise<PurchasedVoucher> {
  return db.tx(async (q) => {
    const offer = await q.query<{ merchant_id: string; cost_kamai: string; active: boolean }>(
      'SELECT merchant_id, cost_kamai, active FROM offers WHERE offer_id = $1',
      [offerId],
    );
    if (offer.rows.length === 0 || !offer.rows[0].active) throw new AppError(404, 'OFFER_NOT_FOUND');
    const { merchant_id: merchantId, cost_kamai } = offer.rows[0];
    const cost = toCents(cost_kamai);

    const week = await q.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM vouchers
        WHERE user_id = $1 AND status <> 'EXPIRED'
          AND (created_at AT TIME ZONE '${RULES.timezone}')::date >= date_trunc('week', (now() AT TIME ZONE '${RULES.timezone}')::date)::date`,
      [userId],
    );
    if (Number(week.rows[0].n) >= RULES.weeklyVoucherLimit) throw new AppError(429, 'ERR_WEEKLY_LIMIT', `Limit of ${RULES.weeklyVoucherLimit} vouchers a week reached`);

    const voucherId = randomUUID();
    const expiresAt = new Date(now.getTime() + RULES.voucherTtlMinutes * 60_000);
    const wallet = await ownedAccount(q, 'USER_WALLET', userId);

    // Debit first: fails with INSUFFICIENT_KAMAI before anything else is written.
    await post(q, {
      type: 'VOUCHER_PURCHASE',
      idempotencyKey: `voucher-buy:${voucherId}`,
      entries: [
        { accountId: wallet, amountCents: -cost },
        { accountId: await systemAccount(q, 'ESCROW'), amountCents: cost },
      ],
      ref: { voucherId, offerId },
    });

    let shortCode = '';
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const clash = await q.query(
        `SELECT 1 FROM vouchers WHERE merchant_id = $1 AND short_code = $2 AND status = 'GENERATED'`,
        [merchantId, candidate],
      );
      if (clash.rows.length === 0) {
        shortCode = candidate;
        break;
      }
    }
    if (!shortCode) throw new AppError(503, 'CODE_SPACE_BUSY', 'try again');

    await q.query(
      `INSERT INTO vouchers(voucher_id, user_id, offer_id, merchant_id, cost_kamai, short_code, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)`,
      [voucherId, userId, offerId, merchantId, cost_kamai, shortCode, expiresAt.toISOString()],
    );
    const bal = await q.query<{ balance: string }>('SELECT balance FROM accounts WHERE account_id = $1', [wallet]);
    return {
      voucherId,
      qrPayload: signToken(secret, voucherId, Math.floor(expiresAt.getTime() / 1000)),
      shortCode,
      expiresAt: expiresAt.toISOString(),
      remainingBalance: bal.rows[0].balance,
    };
  });
}

export type RedeemStatus = 'VALID' | 'EXPIRED' | 'ALREADY_REDEEMED' | 'WRONG_MERCHANT' | 'NOT_FOUND';

export interface RedeemResult {
  status: RedeemStatus;
  voucherId?: string;
  offerTitle?: string;
  costKamai?: string;
}

async function findVoucherId(q: Queryable, secret: string, merchantId: string, tokenOrCode: string): Promise<string | null> {
  const raw = tokenOrCode.trim();
  if (/^\d{6}$/.test(raw)) {
    // A 6-digit code only resolves among this merchant's live vouchers.
    const r = await q.query<{ voucher_id: string }>(
      `SELECT voucher_id FROM vouchers WHERE merchant_id = $1 AND short_code = $2 AND status = 'GENERATED'`,
      [merchantId, raw],
    );
    return r.rows[0]?.voucher_id ?? null;
  }
  return verifyToken(secret, raw)?.voucherId ?? null;
}

export async function redeemVoucher(
  db: Db,
  secret: string,
  merchantId: string,
  tokenOrCode: string,
  now = new Date(),
): Promise<RedeemResult> {
  return db.tx(async (q) => {
    const voucherId = await findVoucherId(q, secret, merchantId, tokenOrCode);
    if (!voucherId) return { status: 'NOT_FOUND' };

    // One conditional UPDATE decides the race: only one scan can flip GENERATED -> REDEEMED.
    const won = await q.query<{ voucher_id: string; cost_kamai: string; offer_id: string }>(
      `UPDATE vouchers SET status = 'REDEEMED', redeemed_at = $3::timestamptz
        WHERE voucher_id = $1 AND merchant_id = $2 AND status = 'GENERATED' AND expires_at > $3::timestamptz
        RETURNING voucher_id, cost_kamai, offer_id`,
      [voucherId, merchantId, now.toISOString()],
    );
    if (won.rows.length === 0) {
      const v = await q.query<{ merchant_id: string; status: string }>(
        'SELECT merchant_id, status FROM vouchers WHERE voucher_id = $1',
        [voucherId],
      );
      if (v.rows.length === 0) return { status: 'NOT_FOUND' };
      if (v.rows[0].merchant_id !== merchantId) return { status: 'WRONG_MERCHANT' };
      if (v.rows[0].status === 'REDEEMED') return { status: 'ALREADY_REDEEMED', voucherId };
      return { status: 'EXPIRED', voucherId };
    }

    const cost = toCents(won.rows[0].cost_kamai);
    await post(q, {
      type: 'VOUCHER_REDEEM',
      idempotencyKey: `voucher-redeem:${voucherId}`,
      entries: [
        { accountId: await systemAccount(q, 'ESCROW'), amountCents: -cost },
        { accountId: await ownedAccount(q, 'MERCHANT_REDEEMED', merchantId), amountCents: cost },
      ],
      ref: { voucherId },
    });
    const offer = await q.query<{ title: string }>('SELECT title FROM offers WHERE offer_id = $1', [won.rows[0].offer_id]);
    return { status: 'VALID', voucherId, offerTitle: offer.rows[0].title, costKamai: fromCents(cost) };
  });
}

/** Refunds unredeemed vouchers past expiry, minus the handling fee. Safe to run repeatedly. */
export async function expireVouchers(db: Db, now = new Date()): Promise<number> {
  return db.tx(async (q) => {
    const due = await q.query<{ voucher_id: string; user_id: string; cost_kamai: string }>(
      `SELECT voucher_id, user_id, cost_kamai FROM vouchers
        WHERE status = 'GENERATED' AND expires_at <= $1::timestamptz
        ORDER BY expires_at FOR UPDATE SKIP LOCKED LIMIT 500`,
      [now.toISOString()],
    );
    for (const v of due.rows) {
      const cost = toCents(v.cost_kamai);
      const fee = Math.round((cost * RULES.expiryRefundFeePct) / 100);
      await q.query(`UPDATE vouchers SET status = 'EXPIRED' WHERE voucher_id = $1`, [v.voucher_id]);
      const entries = [
        { accountId: await systemAccount(q, 'ESCROW'), amountCents: -cost },
        { accountId: await ownedAccount(q, 'USER_WALLET', v.user_id), amountCents: cost - fee },
      ];
      if (fee > 0) entries.push({ accountId: await systemAccount(q, 'PLATFORM_FEE'), amountCents: fee });
      await post(q, { type: 'VOUCHER_EXPIRE', idempotencyKey: `voucher-expire:${v.voucher_id}`, entries, ref: { voucherId: v.voucher_id } });
    }
    return due.rows.length;
  });
}
