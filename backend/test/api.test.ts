import { beforeAll, describe, expect, it } from 'vitest';
import { normalizePhone, type SmsSender } from '../src/auth.js';
import type { Db } from '../src/db.js';
import { loadSecrets } from '../src/config.js';
import { buildServer } from '../src/server.js';
import { freshDb, makeMerchant } from './helpers.js';

let db: Db;
let app: ReturnType<typeof buildServer>;
const inbox = new Map<string, string>();
const sms: SmsSender = {
  async send(phone, text) {
    inbox.set(phone, text.match(/\d{6}/)![0]);
  },
};

async function login(phone: string): Promise<string> {
  const r1 = await app.inject({ method: 'POST', url: '/v1/auth/otp-request', payload: { phone_number: phone } });
  expect(r1.statusCode).toBe(200);
  const code = inbox.get(normalizePhone(phone))!;
  const r2 = await app.inject({ method: 'POST', url: '/v1/auth/otp-verify', payload: { phone_number: phone, code } });
  expect(r2.statusCode).toBe(200);
  return r2.json().access_token;
}

beforeAll(async () => {
  db = await freshDb();
  app = buildServer(db, loadSecrets({ NODE_ENV: 'test' } as any), sms, { rateLimit: false });
  await app.ready();
});

describe('API end to end', () => {
  it('walk, earn, buy a voucher, redeem it at the cafe', async () => {
    const { merchantId, offerId } = await makeMerchant(db, '0.05');
    await db.query(`INSERT INTO users(phone, role, merchant_id) VALUES ('+8801755000111', 'MERCHANT', $1)`, [merchantId]);

    const walker = await login('01711222333');
    const auth = { authorization: `Bearer ${walker}` };

    // no session yet: steps are refused
    const early = await app.inject({
      method: 'POST', url: '/v1/steps/ingest', headers: auth,
      payload: {
        step_delta: 100, start_timestamp: new Date(Date.now() - 120_000).toISOString(), end_timestamp: new Date(Date.now() - 60_000).toISOString(),
        recording_method: 'AUTOMATIC', dominant_activity: 'WALKING',
      },
    });
    expect(early.statusCode).toBe(409);
    expect(early.json().code).toBe('ERR_NO_SESSION');

    // an unverifiable ad does not open a session
    const badAd = await app.inject({ method: 'POST', url: '/v1/session/start', headers: auth, payload: { ad_token: 'not-an-ad-token' } });
    expect(badAd.statusCode).toBe(402);
    const started = await app.inject({ method: 'POST', url: '/v1/session/start', headers: auth, payload: { ad_token: 'dev-ad-start0001' } });
    expect(started.statusCode).toBe(201);
    const reuse = await app.inject({ method: 'POST', url: '/v1/session/end', headers: auth, payload: { ad_token: 'dev-ad-start0001' } });
    expect(reuse.statusCode).toBe(409); // the start ad cannot also end the session

    // A real-time test cannot walk for 15 minutes, so use a short window: 150 steps over ~2.3 minutes.
    const start = new Date(Date.now() - 30_000);
    const end = new Date(Date.now() + 110_000);
    const ing = await app.inject({
      method: 'POST', url: '/v1/steps/ingest', headers: auth,
      payload: {
        step_delta: 150, start_timestamp: start.toISOString(), end_timestamp: end.toISOString(),
        distance_meters: 105, recording_method: 'AUTOMATIC', dominant_activity: 'WALKING',
      },
    });
    expect(ing.statusCode).toBe(200);
    expect(ing.json()).toMatchObject({ status: 'PROCESSED', kamai_pending: '0.07', kamai_credited: false, current_balance: '0.00' });

    const ended = await app.inject({ method: 'POST', url: '/v1/session/end', headers: auth, payload: { ad_token: 'dev-ad-end00001' } });
    expect(ended.statusCode).toBe(200);
    expect(ended.json()).toMatchObject({ steps: 150, kamai_credited: '0.07', current_balance: '0.07' });

    const offers = await app.inject({ method: 'GET', url: '/v1/offers', headers: auth });
    expect(offers.json().offers.length).toBeGreaterThan(0);

    const buy = await app.inject({ method: 'POST', url: '/v1/marketplace/vouchers/purchase', headers: auth, payload: { offer_id: offerId } });
    expect(buy.statusCode).toBe(201);
    const { qr_payload, remaining_balance } = buy.json();
    expect(remaining_balance).toBe('0.02');

    // a walker cannot use the merchant endpoint
    const nope = await app.inject({ method: 'POST', url: '/v1/merchant/redeem', headers: auth, payload: { token_or_code: qr_payload } });
    expect(nope.statusCode).toBe(403);

    const merchant = await login('01755000111');
    const mAuth = { authorization: `Bearer ${merchant}` };
    const ok = await app.inject({ method: 'POST', url: '/v1/merchant/redeem', headers: mAuth, payload: { token_or_code: qr_payload } });
    expect(ok.json()).toMatchObject({ status: 'VALID', offer_title: '20% off coffee' });
    const twice = await app.inject({ method: 'POST', url: '/v1/merchant/redeem', headers: mAuth, payload: { token_or_code: qr_payload } });
    expect(twice.json().status).toBe('ALREADY_REDEEMED');

    const list = await app.inject({ method: 'GET', url: '/v1/merchant/redemptions', headers: mAuth });
    expect(list.json().redemptions.length).toBe(1);
  });

  it('requires a valid token and valid input', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/wallet' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/v1/wallet', headers: { authorization: 'Bearer nonsense' } })).statusCode).toBe(401);
    const bad = await app.inject({ method: 'POST', url: '/v1/auth/otp-request', payload: { phone_number: '12345678' } });
    expect(bad.statusCode).toBe(422);
  });

  it('locks out a wrong OTP after repeated guesses', async () => {
    const phone = '01711999888';
    await app.inject({ method: 'POST', url: '/v1/auth/otp-request', payload: { phone_number: phone } });
    for (let i = 0; i < 5; i++) {
      const r = await app.inject({ method: 'POST', url: '/v1/auth/otp-verify', payload: { phone_number: phone, code: '000000' } });
      expect(r.statusCode).toBe(401);
    }
    const real = inbox.get('+8801711999888')!;
    const late = await app.inject({ method: 'POST', url: '/v1/auth/otp-verify', payload: { phone_number: phone, code: real } });
    expect(late.statusCode).toBe(401); // attempts exhausted even for the right code
  });

  it('limits OTP requests per phone', async () => {
    const phone = '01711777666';
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await app.inject({ method: 'POST', url: '/v1/auth/otp-request', payload: { phone_number: phone } })).statusCode);
    expect(codes).toEqual([200, 200, 200, 429]);
  });

  it('lists history for the signed-in walker only', async () => {
    const t = await login('01733444555');
    const h = await app.inject({ method: 'GET', url: '/v1/history', headers: { authorization: `Bearer ${t}` } });
    expect(h.statusCode).toBe(200);
    expect(h.json()).toEqual({ walks: [], vouchers: [] });
    const anon = await app.inject({ method: 'GET', url: '/v1/history' });
    expect(anon.statusCode).toBe(401);
  });
});
