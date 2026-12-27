import { beforeAll, describe, expect, it } from 'vitest';
import { devAds, noAds } from '../src/ads.js';
import type { Db } from '../src/db.js';
import { auditLedger } from '../src/ledger.js';
import { abandonStaleSessions, activeSession, endSession, startSession } from '../src/sessions.js';
import { ingestStepWindow } from '../src/steps.js';
import { balanceOf, freshDb, makeUser } from './helpers.js';

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const T0 = new Date('2026-12-09T06:00:00Z'); // noon in Dhaka
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
let n = 0;
const ad = () => `dev-ad-${String(++n).padStart(10, '0')}`;

async function walkIn(userId: string, sessionId: string, s: number, e: number, steps: number) {
  return ingestStepWindow(
    db,
    { userId, sessionId, startTs: at(s), endTs: at(e), steps, distanceM: steps * 0.7, recordingMethod: 'AUTOMATIC', dominantActivity: 'WALKING' },
    at(e + 1),
  );
}

describe('ad-gated walk sessions', () => {
  it('holds Kamai during the session and credits it only after the end ad', async () => {
    const u = await makeUser(db);
    const s = await startSession(db, devAds, u, ad(), at(0));
    const r = await walkIn(u, s.sessionId, 0, 20, 2000);
    expect(r.credited).toBe(false);
    expect(r.kamaiMinted).toBe('1.00');
    expect(await balanceOf(db, u)).toBe(0); // nothing yet
    expect((await activeSession(db, u, at(30)))!.pendingKamai).toBe('1.00');

    const done = await endSession(db, devAds, u, ad(), at(25));
    expect(done).toMatchObject({ steps: 2000, kamaiMinted: '1.00', durationMinutes: 25 });
    expect(await balanceOf(db, u)).toBe(100);
    expect(await activeSession(db, u)).toBeNull();
  });

  it('refuses a missing, fake or reused ad', async () => {
    const u = await makeUser(db);
    await expect(startSession(db, devAds, u, 'nope', at(0))).rejects.toMatchObject({ code: 'ERR_AD_NOT_VERIFIED' });
    await expect(startSession(db, noAds, u, ad(), at(0))).rejects.toMatchObject({ code: 'ERR_AD_NOT_VERIFIED' });
    const start = ad();
    await startSession(db, devAds, u, start, at(0));
    await expect(endSession(db, devAds, u, start, at(10))).rejects.toMatchObject({ code: 'ERR_AD_ALREADY_USED' });
    expect(await activeSession(db, u, at(30))).not.toBeNull(); // still open: the failed end changed nothing
    const other = await makeUser(db);
    await expect(startSession(db, devAds, other, start, at(0))).rejects.toMatchObject({ code: 'ERR_AD_ALREADY_USED' });
  });

  it('allows one open session at a time and requires one to end', async () => {
    const u = await makeUser(db);
    await startSession(db, devAds, u, ad(), at(0));
    await expect(startSession(db, devAds, u, ad(), at(1))).rejects.toMatchObject({ code: 'ERR_SESSION_ACTIVE' });
    await endSession(db, devAds, u, ad(), at(2));
    await expect(endSession(db, devAds, u, ad(), at(3))).rejects.toMatchObject({ code: 'ERR_NO_SESSION' });
  });

  it('rejects steps from before the session or without a session', async () => {
    const u = await makeUser(db);
    const s = await startSession(db, devAds, u, ad(), at(30));
    await expect(walkIn(u, s.sessionId, 0, 20, 1000)).rejects.toMatchObject({ code: 'ERR_OUTSIDE_SESSION' });
    await endSession(db, devAds, u, ad(), at(40));
    await expect(walkIn(u, s.sessionId, 31, 39, 800)).rejects.toMatchObject({ code: 'ERR_NO_SESSION' });
  });

  it('pays streak and Plus-free bonuses once, at session end, and still caps the day', async () => {
    const u = await makeUser(db);
    const s = await startSession(db, devAds, u, ad(), at(0));
    await walkIn(u, s.sessionId, 0, 60, 6000);
    const done = await endSession(db, devAds, u, ad(), at(65));
    expect(done.bonusKamai).toBe('0.10');
    expect(done.streakDays).toBe(1);
    expect(await balanceOf(db, u)).toBe(300 + 10);
    const s2 = await startSession(db, devAds, u, ad(), at(70));
    const more = await walkIn(u, s2.sessionId, 70, 150, 8000); // only 4,000 of these fit under the cap
    expect(more.validatedSteps).toBe(4000);
    expect((await endSession(db, devAds, u, ad(), at(155))).kamaiMinted).toBe('2.00');
  });

  it('forfeits a session that is never ended, and frees the daily cap', async () => {
    const u = await makeUser(db);
    const s = await startSession(db, devAds, u, ad(), at(0));
    await walkIn(u, s.sessionId, 0, 60, 6000);
    expect(await activeSession(db, u, at(60 * 4))).toBeNull(); // already gone to the app before the sweep runs
    expect(await abandonStaleSessions(db, at(60 * 4))).toBeGreaterThanOrEqual(1); // sweeps every user, including leftovers from other tests
    expect(await activeSession(db, u)).toBeNull();
    expect(await balanceOf(db, u)).toBe(0);
    const s2 = await startSession(db, devAds, u, ad(), at(60 * 4 + 1));
    const r = await ingestStepWindow(
      db,
      { userId: u, sessionId: s2.sessionId, startTs: at(60 * 4 + 1), endTs: at(60 * 4 + 11), steps: 1000, distanceM: 700, recordingMethod: 'AUTOMATIC', dominantActivity: 'WALKING' },
      at(60 * 4 + 12),
    );
    expect(r.validatedSteps).toBe(1000);
  });

  it('keeps the ledger balanced', async () => {
    expect(await auditLedger(db)).toEqual([]);
  });
});
