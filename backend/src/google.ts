import { createPublicKey, createVerify } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { RULES } from './config.js';
import { AppError, type Db } from './db.js';
import { issueRefresh, signAccess, type SessionUser } from './auth.js';
import { applyReferral } from './growth.js';
import { createOwnedAccount } from './ledger.js';

/** Google's public signing keys, looked up by key id. Replaceable in tests. */
export interface GoogleIdKeys {
  jwk(kid: string): Promise<Record<string, unknown> | null>;
}

export function googleIdKeys(): GoogleIdKeys {
  let cache: { at: number; keys: Record<string, unknown>[] } | null = null;
  const load = async () => {
    if (cache && Date.now() - cache.at < 6 * 3600_000) return cache.keys;
    const res = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new AppError(503, 'ERR_GOOGLE_UNAVAILABLE', 'Google sign-in is unavailable right now');
    cache = { at: Date.now(), keys: ((await res.json()) as { keys: Record<string, unknown>[] }).keys };
    return cache.keys;
  };
  return { jwk: async (kid) => (await load()).find((k) => k.kid === kid) ?? null };
}

export interface GoogleClaims {
  sub: string;
  email: string | null;
}

const bad = () => new AppError(401, 'ERR_GOOGLE_INVALID', 'Google sign-in failed. Try again.');
const b64 = (s: string) => Buffer.from(s, 'base64url');

/** Checks an ID token from the Google sign-in button: signature, issuer, audience (our client ids), expiry. */
export async function verifyGoogleIdToken(idToken: string, audiences: string[], keys: GoogleIdKeys, now = new Date()): Promise<GoogleClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3 || audiences.length === 0) throw bad();
  let header: { alg?: string; kid?: string };
  let claims: { iss?: string; aud?: string; sub?: string; exp?: number; email?: string; email_verified?: boolean | string };
  try {
    header = JSON.parse(b64(parts[0]).toString());
    claims = JSON.parse(b64(parts[1]).toString());
  } catch {
    throw bad();
  }
  if (header.alg !== 'RS256' || !header.kid) throw bad();
  const jwk = await keys.jwk(header.kid);
  if (!jwk) throw bad();
  const verifier = createVerify('RSA-SHA256').update(`${parts[0]}.${parts[1]}`);
  const pem = createPublicKey({ key: jwk as never, format: 'jwk' });
  if (!verifier.verify(pem, b64(parts[2]))) throw bad();
  if (claims.iss !== 'accounts.google.com' && claims.iss !== 'https://accounts.google.com') throw bad();
  if (!claims.aud || !audiences.includes(claims.aud)) throw bad();
  if (!claims.exp || claims.exp * 1000 < now.getTime()) throw bad();
  if (!claims.sub) throw bad();
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  return { sub: claims.sub, email: verified && claims.email ? claims.email.toLowerCase() : null };
}

/** Signs in (or signs up) the walker behind a verified Google identity. */
export async function signInWithGoogle(db: Db, jwtSecret: string, g: GoogleClaims, referralCode?: string, now = new Date()) {
  const out = await db.tx(async (q) => {
    const u = await q.query<{ user_id: string; role: 'USER' | 'MERCHANT'; merchant_id: string | null; suspended: boolean; inserted: boolean }>(
      `INSERT INTO users(google_sub, email) VALUES ($1, $2)
       ON CONFLICT (google_sub) DO UPDATE SET email = COALESCE(EXCLUDED.email, users.email)
       RETURNING user_id, role, merchant_id, suspended, (xmax = 0) AS inserted`,
      [g.sub, g.email],
    );
    const row = u.rows[0];
    const session: SessionUser = { userId: row.user_id, role: row.role, merchantId: row.merchant_id };
    if (row.role === 'USER') await createOwnedAccount(q, 'USER_WALLET', session.userId);
    if (row.inserted && referralCode) {
      await q.exec('SAVEPOINT referral');
      try {
        await applyReferral(q, session.userId, referralCode, now);
        await q.exec('RELEASE SAVEPOINT referral');
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        await q.exec('ROLLBACK TO SAVEPOINT referral');
      }
    }
    const refreshToken = row.suspended ? '' : await issueRefresh(q, session.userId, randomUUID(), now);
    return { session, suspended: row.suspended === true, refreshToken };
  });
  if (out.suspended) throw new AppError(403, 'ERR_SUSPENDED', 'This account is suspended. Contact support.');
  return { accessToken: signAccess(jwtSecret, out.session), refreshToken: out.refreshToken, expiresIn: RULES.accessTokenTtlSeconds, user: out.session };
}
