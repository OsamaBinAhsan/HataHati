// Operator tools: onboarding cafes, offers, suspension, reversals, fraud review. Used by admin.ts and the tests.
import { normalizePhone } from './auth.js';
import type { Db, Queryable } from './db.js';
import { AppError } from './db.js';
import { createOwnedAccount, ownedAccount, post, systemAccount } from './ledger.js';
import { fromCents, toCents } from './money.js';

const audit = (q: Queryable, actor: string, action: string, target: string | null, detail: Record<string, unknown>) =>
  q.query('INSERT INTO admin_actions(actor, action, target, detail) VALUES ($1, $2, $3, $4::jsonb)', [actor, action, target, JSON.stringify(detail)]);

export async function assertNotSuspended(q: Queryable, userId: string): Promise<void> {
  const r = await q.query<{ suspended: boolean }>('SELECT suspended FROM users WHERE user_id = $1', [userId]);
  if (r.rows[0]?.suspended) throw new AppError(403, 'ERR_SUSPENDED', 'This account is suspended. Contact support.');
}

export async function createMerchant(db: Db, actor: string, a: { name: string; address: string; staffPhone: string; commissionPct?: number }) {
  const phone = normalizePhone(a.staffPhone);
  const pct = a.commissionPct ?? 10;
  if (!(pct >= 0 && pct <= 50)) throw new AppError(422, 'ERR_BAD_COMMISSION', 'Commission must be between 0 and 50');
  return db.tx(async (q) => {
    const clash = await q.query<{ role: string }>('SELECT role FROM users WHERE phone = $1', [phone]);
    if (clash.rows.length > 0) throw new AppError(409, 'ERR_PHONE_IN_USE', 'That phone number already has an account');
    const m = await q.query<{ merchant_id: string }>(
      'INSERT INTO merchants(business_name, address_text, commission_rate) VALUES ($1, $2, $3) RETURNING merchant_id',
      [a.name, a.address, pct],
    );
    const merchantId = m.rows[0].merchant_id;
    await createOwnedAccount(q, 'MERCHANT_REDEEMED', merchantId);
    await q.query(`INSERT INTO users(phone, role, merchant_id) VALUES ($1, 'MERCHANT', $2)`, [phone, merchantId]);
    await audit(q, actor, 'merchant.create', merchantId, { name: a.name, staffPhone: phone, commissionPct: pct });
    return { merchantId, staffPhone: phone };
  });
}

export async function addStaff(db: Db, actor: string, merchantId: string, staffPhone: string) {
  const phone = normalizePhone(staffPhone);
  await db.tx(async (q) => {
    const m = await q.query('SELECT 1 FROM merchants WHERE merchant_id = $1', [merchantId]);
    if (m.rows.length === 0) throw new AppError(404, 'ERR_MERCHANT_NOT_FOUND');
    const clash = await q.query('SELECT 1 FROM users WHERE phone = $1', [phone]);
    if (clash.rows.length > 0) throw new AppError(409, 'ERR_PHONE_IN_USE', 'That phone number already has an account');
    await q.query(`INSERT INTO users(phone, role, merchant_id) VALUES ($1, 'MERCHANT', $2)`, [phone, merchantId]);
    await audit(q, actor, 'merchant.add_staff', merchantId, { phone });
  });
}

export async function createOffer(db: Db, actor: string, a: { merchantId: string; title: string; costKamai: number; refValueBdt?: number }) {
  if (!(a.costKamai > 0 && a.costKamai <= 500)) throw new AppError(422, 'ERR_BAD_COST', 'Cost must be between 0 and 500 Kamai');
  return db.tx(async (q) => {
    const m = await q.query('SELECT 1 FROM merchants WHERE merchant_id = $1', [a.merchantId]);
    if (m.rows.length === 0) throw new AppError(404, 'ERR_MERCHANT_NOT_FOUND');
    const o = await q.query<{ offer_id: string }>(
      'INSERT INTO offers(merchant_id, title, cost_kamai, ref_value_bdt) VALUES ($1, $2, $3, $4) RETURNING offer_id',
      [a.merchantId, a.title, a.costKamai.toFixed(2), (a.refValueBdt ?? 0).toFixed(2)],
    );
    await audit(q, actor, 'offer.create', o.rows[0].offer_id, a);
    return { offerId: o.rows[0].offer_id };
  });
}

export async function setOfferActive(db: Db, actor: string, offerId: string, active: boolean) {
  await db.tx(async (q) => {
    const r = await q.query('UPDATE offers SET active = $2 WHERE offer_id = $1 RETURNING 1', [offerId, active]);
    if (r.rows.length === 0) throw new AppError(404, 'ERR_OFFER_NOT_FOUND');
    await audit(q, actor, active ? 'offer.activate' : 'offer.deactivate', offerId, {});
  });
}

/** Finds a walker by phone number, or by email for Google sign-ins. */
async function userByPhone(q: Queryable, who: string) {
  const byEmail = who.includes('@');
  const r = await q.query<{ user_id: string; role: string }>(
    byEmail ? 'SELECT user_id, role FROM users WHERE email = $1' : 'SELECT user_id, role FROM users WHERE phone = $1',
    [byEmail ? who.trim().toLowerCase() : normalizePhone(who)],
  );
  if (r.rows.length === 0) throw new AppError(404, 'ERR_USER_NOT_FOUND');
  return r.rows[0];
}

/** Suspending blocks sign-in, refresh, sessions, step sync and purchases, and revokes every refresh token. Open sessions earn nothing. */
export async function setSuspended(db: Db, actor: string, rawPhone: string, suspended: boolean, reason = '') {
  await db.tx(async (q) => {
    const u = await userByPhone(q, rawPhone);
    await q.query('UPDATE users SET suspended = $2, suspended_reason = $3 WHERE user_id = $1', [u.user_id, suspended, suspended ? reason : null]);
    if (suspended) {
      await q.query('UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1', [u.user_id]);
      const stale = await q.query<{ session_id: string }>(
        `UPDATE walk_sessions SET status = 'ABANDONED', ended_at = now() WHERE user_id = $1 AND status = 'ACTIVE' RETURNING session_id`,
        [u.user_id],
      );
      for (const s of stale.rows) {
        await q.query(`UPDATE step_windows SET valid = FALSE, flag_reason = 'ERR_SUSPENDED', validated_steps = 0, kamai_minted = 0 WHERE session_id = $1`, [s.session_id]);
      }
    }
    await audit(q, actor, suspended ? 'user.suspend' : 'user.unsuspend', u.user_id, { reason });
  });
}

/** Takes back Kamai (for example after confirmed cheating). Never takes more than the wallet holds; reports the shortfall. */
export async function reverseKamai(db: Db, actor: string, rawPhone: string, amount: number, reason: string) {
  if (!(amount > 0)) throw new AppError(422, 'ERR_BAD_AMOUNT');
  if (!reason.trim()) throw new AppError(422, 'ERR_REASON_REQUIRED', 'Say why');
  return db.tx(async (q) => {
    const u = await userByPhone(q, rawPhone);
    const wallet = await ownedAccount(q, 'USER_WALLET', u.user_id);
    const bal = await q.query<{ balance: string }>('SELECT balance FROM accounts WHERE account_id = $1 FOR UPDATE', [wallet]);
    const have = toCents(bal.rows[0].balance);
    const want = Math.round(amount * 100);
    const take = Math.min(have, want);
    if (take > 0) {
      await post(q, {
        type: 'ADMIN_REVERSAL',
        idempotencyKey: `reversal:${u.user_id}:${Date.now()}:${Math.random().toString(36).slice(2)}`,
        entries: [
          { accountId: wallet, amountCents: -take },
          { accountId: await systemAccount(q, 'MINT'), amountCents: take },
        ],
        ref: { actor, reason },
      });
    }
    const out = { reversed: fromCents(take), shortfall: fromCents(want - take) };
    await audit(q, actor, 'kamai.reverse', u.user_id, { amount, reason, ...out });
    return out;
  });
}

export interface FraudRow {
  phone: string;
  reason: string;
  detail: string;
}

/** Candidates for a human to review. Nothing here suspends anyone automatically. */
export async function fraudReport(q: Queryable, days = 7): Promise<FraudRow[]> {
  const rows: FraudRow[] = [];
  const blocked = await q.query<{ phone: string; raw: number; blocked: number }>(
    `SELECT u.phone, SUM(w.raw_steps)::int AS raw, SUM(CASE WHEN NOT w.valid THEN w.raw_steps ELSE 0 END)::int AS blocked
       FROM step_windows w JOIN users u USING (user_id)
      WHERE w.created_at > now() - make_interval(days => $1)
      GROUP BY u.phone HAVING SUM(w.raw_steps) >= 1000
         AND SUM(CASE WHEN NOT w.valid THEN w.raw_steps ELSE 0 END) * 100 >= 30 * SUM(w.raw_steps)
      ORDER BY blocked DESC LIMIT 50`,
    [days],
  );
  for (const r of blocked.rows) rows.push({ phone: r.phone, reason: 'many blocked steps', detail: `${r.blocked} of ${r.raw} steps blocked (${Math.round((r.blocked * 100) / r.raw)}%)` });

  const capped = await q.query<{ phone: string; n: number }>(
    `SELECT phone, COUNT(*)::int AS n FROM (
        SELECT u.phone, (w.start_ts AT TIME ZONE 'Asia/Dhaka')::date AS d
          FROM step_windows w JOIN users u USING (user_id)
         WHERE w.valid AND w.created_at > now() - make_interval(days => $1)
         GROUP BY u.phone, d HAVING SUM(w.validated_steps) >= 9900) t
      GROUP BY phone HAVING COUNT(*) >= GREATEST($1 - 1, 3) ORDER BY n DESC LIMIT 50`,
    [days],
  );
  for (const r of capped.rows) rows.push({ phone: r.phone, reason: 'hits the daily cap almost every day', detail: `${r.n} of the last ${days} days at 9,900+ steps` });

  const rings = await q.query<{ phone: string; n: number; paid: number }>(
    `SELECT r.phone, COUNT(*)::int AS n, SUM(CASE WHEN c.referral_paid THEN 1 ELSE 0 END)::int AS paid
       FROM users c JOIN users r ON r.user_id = c.referred_by
      WHERE c.created_at > now() - make_interval(days => $1)
      GROUP BY r.phone HAVING COUNT(*) >= 5 ORDER BY n DESC LIMIT 50`,
    [days],
  );
  for (const r of rings.rows) rows.push({ phone: r.phone, reason: 'many invited accounts', detail: `${r.n} accounts joined with this code, ${r.paid} reached the bonus` });
  return rows;
}

export async function stats(q: Queryable) {
  const one = async (sql: string) => (await q.query<{ v: string }>(sql)).rows[0].v;
  return {
    walkers: await one(`SELECT COUNT(*)::text AS v FROM users WHERE role = 'USER'`),
    merchants: await one('SELECT COUNT(*)::text AS v FROM merchants'),
    sessionsEnded: await one(`SELECT COUNT(*)::text AS v FROM walk_sessions WHERE status = 'ENDED'`),
    sessionsAbandoned: await one(`SELECT COUNT(*)::text AS v FROM walk_sessions WHERE status = 'ABANDONED'`),
    adViews: await one('SELECT COUNT(*)::text AS v FROM ad_views'),
    kamaiInWallets: await one(`SELECT COALESCE(SUM(balance), 0)::text AS v FROM accounts WHERE kind = 'USER_WALLET'`),
    vouchersRedeemed: await one(`SELECT COUNT(*)::text AS v FROM vouchers WHERE status = 'REDEEMED'`),
    vouchersExpired: await one(`SELECT COUNT(*)::text AS v FROM vouchers WHERE status = 'EXPIRED'`),
  };
}

/**
 * Self-service account deletion (Google Play requires it). The phone number is erased and the account
 * can never sign in again. Ledger rows stay, because they are the financial record and carry no personal data.
 */
export async function deleteAccount(db: Db, userId: string) {
  await db.tx(async (q) => {
    await q.query(
      `UPDATE users SET phone = 'deleted:' || user_id::text, suspended = TRUE, suspended_reason = 'deleted by user', deleted_at = now(), google_sub = NULL, email = NULL, referral_code = 'DEL' || upper(substr(md5(user_id::text), 1, 8))
        WHERE user_id = $1 AND role = 'USER'`,
      [userId],
    );
    await q.query('UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1', [userId]);
    const stale = await q.query<{ session_id: string }>(
      `UPDATE walk_sessions SET status = 'ABANDONED', ended_at = now() WHERE user_id = $1 AND status = 'ACTIVE' RETURNING session_id`,
      [userId],
    );
    for (const s of stale.rows) {
      await q.query(`UPDATE step_windows SET valid = FALSE, flag_reason = 'ERR_DELETED', validated_steps = 0, kamai_minted = 0 WHERE session_id = $1`, [s.session_id]);
    }
    // Live vouchers are left alone: they lapse within minutes and the expiry sweep settles the escrow.
    await audit(q, 'user', 'user.delete', userId, {});
  });
}
