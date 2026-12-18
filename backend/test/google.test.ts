import { createSign, generateKeyPairSync } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.js';
import { loadSecrets } from '../src/config.js';
import type { GoogleIdKeys } from '../src/google.js';
import { buildServer } from '../src/server.js';
import { auditLedger } from '../src/ledger.js';
import { freshDb } from './helpers.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const keys: GoogleIdKeys = { async jwk(kid) { return kid === 'k1' ? jwk : null; } };
const CLIENT = '1234-web.apps.googleusercontent.com';

function token(over: Record<string, unknown> = {}, kid = 'k1', key = privateKey) {
  const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })).toString('base64url');
  const body = { iss: 'https://accounts.google.com', aud: CLIENT, sub: 'g-sub-1', email: 'Walker@Example.com', email_verified: true, exp: Math.floor(Date.now() / 1000) + 3600, ...over };
  const p = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = createSign('RSA-SHA256').update(`${h}.${p}`).sign(key).toString('base64url');
  return `${h}.${p}.${sig}`;
}

let db: Db;
let app: ReturnType<typeof buildServer>;
const post = (id_token: string, referral_code?: string) => app.inject({ method: 'POST', url: '/v1/auth/google', payload: { id_token, referral_code } });

beforeAll(async () => {
  db = await freshDb();
  app = buildServer(db, loadSecrets({ NODE_ENV: 'test' } as never), { async send() {} }, { rateLimit: false, googleKeys: keys, googleClientIds: [CLIENT] });
  await app.ready();
});

describe('Google sign-in', () => {
  it('creates a walker with a wallet, and the same Google account signs back in to the same walker', async () => {
    const a = await post(token());
    expect(a.statusCode).toBe(200);
    expect(a.json().refresh_token).toBeTruthy();
    const w = await app.inject({ method: 'GET', url: '/v1/wallet', headers: { authorization: `Bearer ${a.json().access_token}` } });
    expect(w.statusCode).toBe(200);
    const b = await post(token());
    expect(b.json().user.user_id).toBe(a.json().user.user_id);
    const row = await db.query<{ email: string; phone: string | null }>('SELECT email, phone FROM users WHERE user_id = $1', [a.json().user.user_id]);
    expect(row.rows[0]).toEqual({ email: 'walker@example.com', phone: null });
  });

  it('rejects wrong audience, wrong issuer, expired, tampered, unknown key and bad signer', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    const cases = [
      token({ aud: 'someone-else.apps.googleusercontent.com' }),
      token({ iss: 'https://evil.example.com' }),
      token({ exp: Math.floor(Date.now() / 1000) - 10 }),
      token({}, 'k2'),
      token({}, 'k1', other),
      token().replace(/\.[^.]+\./, '.' + Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: CLIENT, sub: 'admin', exp: 9999999999 })).toString('base64url') + '.'),
      'x'.repeat(120),
    ];
    for (const c of cases) {
      const r = await post(c);
      expect(r.statusCode, c.slice(0, 20)).toBe(401);
      expect(r.json().code).toBe('ERR_GOOGLE_INVALID');
    }
  });

  it('applies an invite code on first sign-in only, and a bad code never blocks sign-up', async () => {
    const inviter = await post(token({ sub: 'inviter-1', email: 'i@example.com' }));
    const code = (await app.inject({ method: 'GET', url: '/v1/wallet', headers: { authorization: `Bearer ${inviter.json().access_token}` } })).json().referral_code;
    const friend = await post(token({ sub: 'friend-1', email: 'f@example.com' }), code);
    expect(friend.statusCode).toBe(200);
    const bad = await post(token({ sub: 'friend-2', email: 'f2@example.com' }), 'NOPE1234');
    expect(bad.statusCode).toBe(200);
    expect(await auditLedger(db)).toEqual([]);
  });

  it('blocks suspended accounts and erases the Google identity on deletion', async () => {
    const t = (await post(token({ sub: 'gone-1', email: 'gone@example.com' }))).json();
    expect((await app.inject({ method: 'DELETE', url: '/v1/me', headers: { authorization: `Bearer ${t.access_token}` } })).statusCode).toBe(200);
    const row = await db.query<{ email: string | null; google_sub: string | null }>('SELECT email, google_sub FROM users WHERE user_id = $1', [t.user.user_id]);
    expect(row.rows[0]).toEqual({ email: null, google_sub: null });
    // signing in again with the same Google account starts a fresh account
    const again = await post(token({ sub: 'gone-1', email: 'gone@example.com' }));
    expect(again.json().user.user_id).not.toBe(t.user.user_id);
    await db.query(`UPDATE users SET suspended = TRUE WHERE google_sub = 'gone-1'`);
    expect((await post(token({ sub: 'gone-1', email: 'gone@example.com' }))).json().code).toBe('ERR_SUSPENDED');
  });

  it('says so when Google sign-in is not configured', async () => {
    const off = buildServer(db, loadSecrets({ NODE_ENV: 'test' } as never), { async send() {} }, { rateLimit: false, googleKeys: keys, googleClientIds: [] });
    await off.ready();
    const r = await off.inject({ method: 'POST', url: '/v1/auth/google', payload: { id_token: token() } });
    expect(r.statusCode).toBe(503);
    expect(r.json().code).toBe('ERR_GOOGLE_OFF');
  });
});
