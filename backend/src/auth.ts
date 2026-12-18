import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { RULES } from './config.js';
import type { Db, Queryable } from './db.js';
import { AppError } from './db.js';
import { applyReferral } from './growth.js';
import { createOwnedAccount } from './ledger.js';

export interface SmsSender {
  send(phone: string, text: string): Promise<void>;
}

/** Development sender: prints the code. Replace with a Bangladesh SMS provider in production. */
export const consoleSms: SmsSender = {
  async send(phone, text) {
    console.log(`[sms -> ${phone}] ${text}`);
  },
};

export interface SessionUser {
  userId: string;
  role: 'USER' | 'MERCHANT';
  merchantId: string | null;
}

// Bangladesh mobile numbers: +8801XXXXXXXXX (11 digits after +880 prefix rules: 01[3-9] + 8 digits)
export function normalizePhone(input: string): string {
  const digits = input.replace(/[\s-]/g, '');
  const m = digits.match(/^(?:\+?880|0)?(1[3-9]\d{8})$/);
  if (!m) throw new AppError(422, 'ERR_BAD_PHONE', 'Enter a valid Bangladesh mobile number');
  return `+880${m[1]}`;
}

const hashCode = (secret: string, phone: string, code: string) =>
  createHash('sha256').update(`${secret}:${phone}:${code}`).digest('hex');

export async function requestOtp(db: Db, secret: string, sms: SmsSender, rawPhone: string, now = new Date()): Promise<void> {
  const phone = normalizePhone(rawPhone);
  const recent = await db.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM otp_codes WHERE phone = $1 AND created_at > $2::timestamptz - interval '10 minutes'`,
    [phone, now.toISOString()],
  );
  if (Number(recent.rows[0].n) >= RULES.otpMaxRequestsPer10Min) {
    throw new AppError(429, 'ERR_OTP_RATE_LIMIT', 'Too many codes requested. Try again in a few minutes.');
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await db.query(
    `INSERT INTO otp_codes(phone, code_hash, expires_at, created_at) VALUES ($1, $2, $3::timestamptz, $4::timestamptz)`,
    [phone, hashCode(secret, phone, code), new Date(now.getTime() + RULES.otpTtlMinutes * 60_000).toISOString(), now.toISOString()],
  );
  await sms.send(phone, `Your HataHati code is ${code}. It expires in ${RULES.otpTtlMinutes} minutes.`);
}

export async function verifyOtp(
  db: Db,
  secrets: { otp: string; jwt: string },
  rawPhone: string,
  code: string,
  now = new Date(),
  referralCode?: string,
): Promise<{ accessToken: string; refreshToken: string; expiresIn: number; user: SessionUser }> {
  const phone = normalizePhone(rawPhone);
  // Failed guesses must be recorded even though we then report an error, so the
  // transaction returns a result and the error is thrown only after it commits.
  const outcome = await db.tx(async (q): Promise<(SessionUser & { suspended: boolean; refreshToken: string }) | null> => {
    const r = await q.query<{ otp_id: string; code_hash: string; attempts: number }>(
      `SELECT otp_id, code_hash, attempts FROM otp_codes
        WHERE phone = $1 AND NOT used AND expires_at > $2::timestamptz
        ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [phone, now.toISOString()],
    );
    const row = r.rows[0];
    if (!row || Number(row.attempts) >= RULES.otpMaxAttempts) return null;
    const given = Buffer.from(hashCode(secrets.otp, phone, code.trim()));
    const want = Buffer.from(row.code_hash);
    if (given.length !== want.length || !timingSafeEqual(given, want)) {
      await q.query('UPDATE otp_codes SET attempts = attempts + 1 WHERE otp_id = $1', [row.otp_id]);
      return null;
    }
    await q.query('UPDATE otp_codes SET used = TRUE WHERE otp_id = $1', [row.otp_id]);

    const u = await q.query<{ user_id: string; role: 'USER' | 'MERCHANT'; merchant_id: string | null; inserted: boolean; suspended: boolean }>(
      `INSERT INTO users(phone) VALUES ($1) ON CONFLICT (phone) DO UPDATE SET phone = EXCLUDED.phone
       RETURNING user_id, role, merchant_id, suspended, (xmax = 0) AS inserted`,
      [phone],
    );
    const s: SessionUser = { userId: u.rows[0].user_id, role: u.rows[0].role, merchantId: u.rows[0].merchant_id };
    if (s.role === 'USER') await createOwnedAccount(q, 'USER_WALLET', s.userId);
    if (u.rows[0].inserted && referralCode) {
      // A bad invite code must never block signup.
      await q.exec('SAVEPOINT referral');
      try {
        await applyReferral(q, s.userId, referralCode, now);
        await q.exec('RELEASE SAVEPOINT referral');
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        await q.exec('ROLLBACK TO SAVEPOINT referral');
      }
    }
    const suspended = u.rows[0].suspended === true;
    const refreshToken = suspended ? '' : await issueRefresh(q, s.userId, undefined, now);
    return { ...s, suspended, refreshToken };
  });
  if (!outcome) throw new AppError(401, 'ERR_OTP_INVALID', 'Code expired or invalid');
  if (outcome.suspended) throw new AppError(403, 'ERR_SUSPENDED', 'This account is suspended. Contact support.');
  const user: SessionUser = { userId: outcome.userId, role: outcome.role, merchantId: outcome.merchantId };
  return { accessToken: signAccess(secrets.jwt, user), refreshToken: outcome.refreshToken, expiresIn: RULES.accessTokenTtlSeconds, user };
}

export function signAccess(secret: string, user: SessionUser): string {
  return jwt.sign({ sub: user.userId, role: user.role, mid: user.merchantId }, secret, {
    algorithm: 'HS256',
    expiresIn: RULES.accessTokenTtlSeconds,
  });
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Creates a refresh token. Only its hash is stored. A token belongs to a family (one per login). */
export async function issueRefresh(q: Queryable, userId: string, familyId: string = randomUUID(), now = new Date()): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await q.query(
    `INSERT INTO refresh_tokens(token_hash, user_id, family_id, expires_at) VALUES ($1, $2, $3, $4::timestamptz)`,
    [sha256(token), userId, familyId, new Date(now.getTime() + RULES.refreshTokenTtlDays * 86_400_000).toISOString()],
  );
  return token;
}

/**
 * Swaps a refresh token for a new access token and a new refresh token. Each token works once.
 * Presenting a spent token means it was probably stolen, so the whole login family is revoked.
 */
export async function rotateRefresh(db: Db, jwtSecret: string, token: string, now = new Date()) {
  type Out = { kind: 'ok'; user: SessionUser; refreshToken: string } | { kind: 'bad' } | { kind: 'suspended' };
  const out = await db.tx(async (q): Promise<Out> => {
    const r = await q.query<{ user_id: string; family_id: string; expires_at: string; used: boolean; revoked: boolean }>(
      'SELECT user_id, family_id, expires_at, used, revoked FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE',
      [sha256(token)],
    );
    const row = r.rows[0];
    if (!row) return { kind: 'bad' };
    if (row.used || row.revoked) {
      await q.query('UPDATE refresh_tokens SET revoked = TRUE WHERE family_id = $1', [row.family_id]);
      return { kind: 'bad' };
    }
    if (new Date(row.expires_at).getTime() <= now.getTime()) return { kind: 'bad' };
    const u = await q.query<{ role: 'USER' | 'MERCHANT'; merchant_id: string | null; suspended: boolean }>(
      'SELECT role, merchant_id, suspended FROM users WHERE user_id = $1',
      [row.user_id],
    );
    if (u.rows[0].suspended) {
      await q.query('UPDATE refresh_tokens SET revoked = TRUE WHERE family_id = $1', [row.family_id]);
      return { kind: 'suspended' };
    }
    await q.query('UPDATE refresh_tokens SET used = TRUE WHERE token_hash = $1', [sha256(token)]);
    const user: SessionUser = { userId: row.user_id, role: u.rows[0].role, merchantId: u.rows[0].merchant_id };
    return { kind: 'ok', user, refreshToken: await issueRefresh(q, row.user_id, row.family_id, now) };
  });
  if (out.kind === 'suspended') throw new AppError(403, 'ERR_SUSPENDED', 'This account is suspended. Contact support.');
  if (out.kind === 'bad') throw new AppError(401, 'ERR_REFRESH_INVALID', 'Sign in again');
  return { accessToken: signAccess(jwtSecret, out.user), refreshToken: out.refreshToken, expiresIn: RULES.accessTokenTtlSeconds, user: out.user };
}

export async function revokeRefresh(db: Db, token: string): Promise<void> {
  await db.query(
    `UPDATE refresh_tokens SET revoked = TRUE WHERE family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1)`,
    [sha256(token)],
  );
}

export function readSession(secret: string, header: string | undefined): SessionUser {
  const token = header?.startsWith('Bearer ') ? header.slice(7) : '';
  try {
    const p = jwt.verify(token, secret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    return { userId: String(p.sub), role: p.role, merchantId: p.mid ?? null };
  } catch {
    throw new AppError(401, 'ERR_UNAUTHENTICATED', 'Sign in again');
  }
}
