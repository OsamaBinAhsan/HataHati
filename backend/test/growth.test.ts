import { beforeAll, describe, expect, it } from 'vitest';
import { requestOtp, verifyOtp } from '../src/auth.js';
import type { Db } from '../src/db.js';
import { applyReferral, grantPlus, growthSummary } from '../src/growth.js';
import { auditLedger } from '../src/ledger.js';
import { ingestStepWindow } from '../src/steps.js';
import { balanceOf, freshDb, makeUser } from './helpers.js';

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const DAY0 = new Date('2026-12-09T06:00:00Z'); // noon in Dhaka
const day = (n: number, min = 0) => new Date(DAY0.getTime() + n * 86_400_000 + min * 60_000);

async function walk(userId: string, d: number, steps: number, startMin = 0, now?: Date) {
  const mins = Math.ceil(steps / 100);
  return ingestStepWindow(
    db,
    {
      userId, startTs: day(d, startMin), endTs: day(d, startMin + mins), steps,
      distanceM: steps * 0.7, recordingMethod: 'AUTOMATIC', dominantActivity: 'WALKING',
    },
    now ?? day(d, startMin + mins + 5),
  );
}

describe('Plus tier', () => {
  it('doubles the rate and the daily cap', async () => {
    const u = await makeUser(db);
    await grantPlus(db, u, 30, day(0));
    const r = await walk(u, 0, 4000, 0, day(0, 100));
    expect(r.plus).toBe(true);
    expect(r.kamaiMinted).toBe('4.00');
    expect(r.dailyStepCap).toBe(20_000);
  });
  it('lapses after expiry', async () => {
    const u = await makeUser(db);
    await grantPlus(db, u, 1, day(0));
    const r = await walk(u, 3, 1000);
    expect(r.plus).toBe(false);
    expect(r.kamaiMinted).toBe('0.50');
  });
  it('extends from the current expiry, not from today', async () => {
    const u = await makeUser(db);
    const a = await grantPlus(db, u, 10, day(0));
    const b = await grantPlus(db, u, 10, day(0));
    expect(b.getTime() - a.getTime()).toBe(10 * 86_400_000);
  });
});

describe('streaks', () => {
  it('pays nothing below the daily threshold, then a growing bonus on consecutive days', async () => {
    const u = await makeUser(db);
    expect((await walk(u, 0, 3000)).bonusKamai).toBe('0.00');
    const d1 = await walk(u, 0, 2000, 60); // crosses 5,000 today
    expect(d1.streakDays).toBe(1);
    expect(d1.bonusKamai).toBe('0.10');
    const again = await walk(u, 0, 1000, 120); // same day: no second bonus
    expect(again.bonusKamai).toBe('0.00');
    expect((await walk(u, 1, 5000)).bonusKamai).toBe('0.20');
    expect((await walk(u, 2, 5000)).streakDays).toBe(3);
  });
  it('resets after a missed day and caps the bonus at 5 days', async () => {
    const u = await makeUser(db);
    for (let d = 0; d < 9; d++) await walk(u, d, 5000);
    const nine = await walk(u, 9, 5000);
    expect(nine.streakDays).toBe(10);
    expect(nine.bonusKamai).toBe('0.50');
    const gap = await walk(u, 12, 5000);
    expect(gap.streakDays).toBe(1);
    expect(gap.bonusKamai).toBe('0.10');
  });
  it('shows a lapsed streak as zero in the summary', async () => {
    const u = await makeUser(db);
    await walk(u, 0, 5000);
    expect((await growthSummary(db, u, day(1, 10))).streak_days).toBe(1);
    expect((await growthSummary(db, u, day(5))).streak_days).toBe(0);
  });
});

describe('referrals', () => {
  async function code(u: string) {
    return (await db.query<{ referral_code: string }>('SELECT referral_code FROM users WHERE user_id = $1', [u])).rows[0].referral_code;
  }
  it('pays both sides once, after the new walker reaches 5,000 steps', async () => {
    const a = await makeUser(db);
    const b = await makeUser(db);
    const aCode = (await code(a)).toLowerCase();
    await db.tx((q) => applyReferral(q, b, ` ${aCode} `, day(0)));
    await walk(b, 0, 3000); // 3.00 Kamai, no bonus yet
    expect(await balanceOf(db, a)).toBe(0);
    await walk(b, 0, 2000, 60); // total 5,000 -> 5.00 steps, +0.05 streak, +1.00 referral
    expect(await balanceOf(db, a)).toBe(100);
    expect(await balanceOf(db, b)).toBe(250 + 10 + 100);
    await walk(b, 0, 1000, 120);
    expect(await balanceOf(db, a)).toBe(100); // not paid twice
    expect((await growthSummary(db, a)).referrals_rewarded).toBe(1);
  });
  it('rejects self, loops, unknown codes and late codes', async () => {
    const a = await makeUser(db);
    const b = await makeUser(db);
    const c = await makeUser(db);
    const [ca, cb] = [await code(a), await code(b)];
    await expect(db.tx((q) => applyReferral(q, a, 'NOSUCHCODE'))).rejects.toMatchObject({ code: 'ERR_REFERRAL_INVALID' });
    await expect(db.tx((q) => applyReferral(q, a, ca))).rejects.toMatchObject({ code: 'ERR_REFERRAL_INVALID' });
    await db.tx((q) => applyReferral(q, a, cb));
    await expect(db.tx((q) => applyReferral(q, b, ca))).rejects.toMatchObject({ code: 'ERR_REFERRAL_INVALID' }); // two-person loop
    await expect(db.tx((q) => applyReferral(q, a, cb))).rejects.toMatchObject({ code: 'ERR_REFERRAL_INVALID' }); // only once
    await expect(db.tx((q) => applyReferral(q, c, ca, day(30)))).rejects.toMatchObject({ code: 'ERR_REFERRAL_INVALID' }); // too late
  });
  it('stops rewarding the referrer after 20 referrals but still pays the newcomer', async () => {
    const a = await makeUser(db);
    const aCode = await code(a);
    let last = '';
    for (let i = 0; i < 21; i++) {
      const b = await makeUser(db);
      await db.tx((q) => applyReferral(q, b, aCode, day(0)));
      await walk(b, 0, 5000);
      last = b;
    }
    expect(await balanceOf(db, a)).toBe(2000);
    expect(await balanceOf(db, last)).toBe(250 + 10 + 100);
  });
  it('applies a code at signup and ignores a bad one without blocking signup', async () => {
    const a = await makeUser(db);
    const sms: string[] = [];
    const s = { async send(_p: string, t: string) { sms.push(t); } };
    const secrets = { otp: 'o'.repeat(16), jwt: 'j'.repeat(16) };
    const phones = ['01911111111', '01922222222'];
    for (const [i, ph] of phones.entries()) {
      await requestOtp(db, secrets.otp, s, ph);
      const otp = sms.at(-1)!.match(/\d{6}/)![0];
      const r = await verifyOtp(db, secrets, ph, otp, new Date(), i === 0 ? await code(a) : 'BADCODE99');
      const row = await db.query<{ referred_by: string | null }>('SELECT referred_by FROM users WHERE user_id = $1', [r.user.userId]);
      expect(row.rows[0].referred_by).toBe(i === 0 ? a : null);
    }
  });
});

describe('ledger stays balanced', () => {
  it('audits clean after all bonuses', async () => {
    expect(await auditLedger(db)).toEqual([]);
  });
});
