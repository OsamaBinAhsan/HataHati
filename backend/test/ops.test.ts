import { createSign, generateKeyPairSync } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { admobAds, verifyAdmobCallback, type KeyProvider } from '../src/admob.js';
import { normalizePhone, type SmsSender } from '../src/auth.js';
import { loadSecrets } from '../src/config.js';
import type { Db } from '../src/db.js';
import { auditLedger } from '../src/ledger.js';
import * as ops from '../src/ops.js';
import { buildServer } from '../src/server.js';
import { startSession } from '../src/sessions.js';
import { ingestStepWindow } from '../src/steps.js';
import { devAds } from '../src/ads.js';
import { balanceOf, freshDb, makeUser } from './helpers.js';

let db: Db;
let app: ReturnType<typeof buildServer>;
const inbox = new Map<string, string>();
const sms: SmsSender = { async send(phone, text) { inbox.set(phone, text.match(/\d{6}/)![0]); } };

async function login(phone: string) {
  await app.inject({ method: 'POST', url: '/v1/auth/otp-request', payload: { phone_number: phone } });
  const code = inbox.get(normalizePhone(phone))!;
  return app.inject({ method: 'POST', url: '/v1/auth/otp-verify', payload: { phone_number: phone, code } });
}

// A throwaway key pair stands in for Google's signing key.
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const keys: KeyProvider = { async pem(id) { return id === '77' ? pem : null; } };
const signed = (params: Record<string, string>, keyId = '77') => {
  const message = new URLSearchParams(params).toString();
  const sig = createSign('sha256').update(message).sign(privateKey).toString('base64url');
  return `${message}&signature=${sig}&key_id=${keyId}`;
};

beforeAll(async () => {
  db = await freshDb();
  app = buildServer(db, loadSecrets({ NODE_ENV: 'test' } as any), sms, { rateLimit: false, adKeys: keys });
  await app.ready();
});

describe('refresh tokens', () => {
  it('rotate once, and reuse of a spent token revokes the whole login', async () => {
    const r = (await login('01712000001')).json();
    expect(r.refresh_token).toBeTruthy();
    const a = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: r.refresh_token } });
    expect(a.statusCode).toBe(200);
    const next = a.json().refresh_token;
    expect(next).not.toBe(r.refresh_token);
    // replaying the old token is theft: it fails and kills the new one too
    const replay = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: r.refresh_token } });
    expect(replay.statusCode).toBe(401);
    const afterReplay = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: next } });
    expect(afterReplay.statusCode).toBe(401);
  });
  it('logout revokes, and nonsense is refused', async () => {
    const r = (await login('01712000002')).json();
    await app.inject({ method: 'POST', url: '/v1/auth/logout', payload: { refresh_token: r.refresh_token } });
    expect((await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: r.refresh_token } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: 'x'.repeat(43) } })).statusCode).toBe(401);
  });
});

describe('suspension', () => {
  it('blocks sign-in, refresh and sessions, and frees open sessions', async () => {
    const r = (await login('01712000003')).json();
    const auth = { authorization: `Bearer ${r.access_token}` };
    const ok = await app.inject({ method: 'POST', url: '/v1/session/start', headers: auth, payload: { ad_token: 'dev-ad-suspend01' } });
    expect(ok.statusCode).toBe(201);
    await ops.setSuspended(db, 'test', '01712000003', true, 'cheating');
    expect((await app.inject({ method: 'POST', url: '/v1/session/start', headers: auth, payload: { ad_token: 'dev-ad-suspend02' } })).json().code).toBe('ERR_SUSPENDED');
    expect((await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: r.refresh_token } })).statusCode).toBe(401);
    expect((await login('01712000003')).json().code).toBe('ERR_SUSPENDED');
    await ops.setSuspended(db, 'test', '01712000003', false);
    expect((await login('01712000003')).statusCode).toBe(200);
  });
});

describe('response headers', () => {
  it('sends security headers, and the merchant page may use its camera', async () => {
    const api = await app.inject({ method: 'GET', url: '/healthz' });
    expect(api.headers['x-content-type-options']).toBe('nosniff');
    expect(api.headers['cache-control']).toBe('no-store');
    expect(api.headers['content-security-policy']).toContain("default-src 'none'");
    const page = await app.inject({ method: 'GET', url: '/partner' });
    expect(page.headers['permissions-policy']).toBe('camera=(self)');
    expect(page.headers['x-frame-options']).toBe('DENY');
  });
});

describe('AdMob server-side verification', () => {
  it('accepts a correctly signed callback and lets that ad start a session once', async () => {
    const u = await makeUser(db);
    const q = signed({ ad_network: '5450213213286189855', ad_unit: '123', custom_data: 'START:nonceStart0001', reward_amount: '1', reward_item: 'walk', timestamp: '1760000000000', transaction_id: 'TX-START-1', user_id: u });
    const res = await app.inject({ method: 'GET', url: `/v1/ads/admob-ssv?${q}` });
    expect(res.statusCode).toBe(200);
    const ads = admobAds(db);
    expect(await ads.verify(u, 'START', 'nonceStart0001')).toBe(true);
    expect(await ads.verify(u, 'END', 'nonceStart0001')).toBe(false); // wrong purpose
    expect(await ads.verify(await makeUser(db), 'START', 'nonceStart0001')).toBe(false); // wrong walker
    await startSession(db, ads, u, 'nonceStart0001');
    await expect(startSession(db, ads, await makeUser(db), 'nonceStart0001')).rejects.toBeTruthy();
  });
  it('rejects tampering, bad keys and missing signatures', async () => {
    const u = await makeUser(db);
    const q = signed({ custom_data: 'START:nonceTamper01', transaction_id: 'TX-X', user_id: u });
    await expect(verifyAdmobCallback(q.replace('TX-X', 'TX-Y'), keys)).rejects.toMatchObject({ code: 'ERR_SSV_INVALID' });
    await expect(verifyAdmobCallback(signed({ custom_data: 'START:nonceTamper01', transaction_id: 'TX-X', user_id: u }, '99'), keys)).rejects.toMatchObject({ code: 'ERR_SSV_INVALID' });
    await expect(verifyAdmobCallback('custom_data=START:nonceTamper01&transaction_id=TX-X', keys)).rejects.toMatchObject({ code: 'ERR_SSV_INVALID' });
    await expect(verifyAdmobCallback(signed({ custom_data: 'WIN:nonceTamper01', transaction_id: 'TX-X', user_id: u }), keys)).rejects.toMatchObject({ code: 'ERR_SSV_INVALID' });
    expect((await app.inject({ method: 'GET', url: `/v1/ads/admob-ssv?${q.replace('TX-X', 'TX-Z')}` })).statusCode).toBe(403);
  });
});

describe('account deletion and legal pages', () => {
  it('erases the phone, blocks sign-in and keeps the ledger intact', async () => {
    const r = (await login('01712000009')).json();
    const auth = { authorization: `Bearer ${r.access_token}` };
    expect((await app.inject({ method: 'DELETE', url: '/v1/me', headers: auth })).statusCode).toBe(200);
    const row = await db.query<{ phone: string }>('SELECT phone FROM users WHERE user_id = $1', [r.user.user_id]);
    expect(row.rows[0].phone).toBe('deleted:' + r.user.user_id);
    expect((await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: r.refresh_token } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/v1/session/start', headers: auth, payload: { ad_token: 'dev-ad-deleted01' } })).json().code).toBe('ERR_SUSPENDED');
    expect(await auditLedger(db)).toEqual([]);
    // the same number can register again as a brand new account
    expect((await login('01712000009')).statusCode).toBe(200);
  });
  it('serves the privacy policy and terms', async () => {
    for (const p of ['/privacy', '/terms']) {
      const res = await app.inject({ method: 'GET', url: p });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    }
  });
});

describe('operator tools', () => {
  it('onboards a cafe with a staff login and an offer, and keeps an audit trail', async () => {
    const m = await ops.createMerchant(db, 'tester', { name: 'Test Cafe 2', address: 'Block D', staffPhone: '01733000001', commissionPct: 12 });
    const o = await ops.createOffer(db, 'tester', { merchantId: m.merchantId, title: '15% off', costKamai: 12, refValueBdt: 40 });
    await ops.setOfferActive(db, 'tester', o.offerId, false);
    await expect(ops.createMerchant(db, 'tester', { name: 'Dup', address: 'x', staffPhone: '01733000001' })).rejects.toMatchObject({ code: 'ERR_PHONE_IN_USE' });
    await expect(ops.createOffer(db, 'tester', { merchantId: m.merchantId, title: 'bad', costKamai: 0 })).rejects.toMatchObject({ code: 'ERR_BAD_COST' });
    const log = await db.query<{ action: string }>(`SELECT action FROM admin_actions WHERE actor = 'tester' ORDER BY id`);
    expect(log.rows.map((r) => r.action)).toEqual(['merchant.create', 'offer.create', 'offer.deactivate']);
  });
  it('reverses Kamai only up to the balance and reports the shortfall', async () => {
    const u = await makeUser(db, 500);
    const phone = (await db.query<{ phone: string }>('SELECT phone FROM users WHERE user_id = $1', [u])).rows[0].phone;
    expect(await ops.reverseKamai(db, 'tester', phone, 2, 'cheating')).toEqual({ reversed: '2.00', shortfall: '0.00' });
    expect(await balanceOf(db, u)).toBe(300);
    expect(await ops.reverseKamai(db, 'tester', phone, 10, 'cheating')).toEqual({ reversed: '3.00', shortfall: '7.00' });
    expect(await balanceOf(db, u)).toBe(0);
    await expect(ops.reverseKamai(db, 'tester', phone, 1, ' ')).rejects.toMatchObject({ code: 'ERR_REASON_REQUIRED' });
    expect(await auditLedger(db)).toEqual([]);
  });
  it('flags a walker whose steps are mostly blocked', async () => {
    const u = await makeUser(db);
    const phone = (await db.query<{ phone: string }>('SELECT phone FROM users WHERE user_id = $1', [u])).rows[0].phone;
    const t = new Date();
    const s = await startSession(db, devAds, u, `dev-ad-fraud${Math.random().toString(36).slice(2, 10)}`, new Date(t.getTime() - 3_600_000));
    for (let i = 0; i < 3; i++) {
      await ingestStepWindow(db, { userId: u, sessionId: s.sessionId, startTs: new Date(t.getTime() - 3_500_000 + i * 600_000), endTs: new Date(t.getTime() - 2_950_000 + i * 600_000), steps: 600, distanceM: 1500, recordingMethod: 'AUTOMATIC', dominantActivity: 'WALKING' }, t);
    }
    const rows = await ops.fraudReport(db, 7);
    expect(rows.some((r) => r.phone === phone && r.reason === 'many blocked steps')).toBe(true);
  });
  it('summarises the system', async () => {
    const s = await ops.stats(db);
    expect(Number(s.walkers)).toBeGreaterThan(0);
  });
});
