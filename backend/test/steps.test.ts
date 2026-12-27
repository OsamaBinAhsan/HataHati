import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.js';
import { auditLedger } from '../src/ledger.js';
import { ingestStepWindow, type StepWindowInput } from '../src/steps.js';
import { balanceOf, freshDb, makeUser } from './helpers.js';

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

// 2026-12-09 12:00 Dhaka = 06:00 UTC
const NOON = new Date('2026-12-09T06:00:00Z');
const at = (min: number) => new Date(NOON.getTime() + min * 60_000);

async function ingest(userId: string, o: Partial<StepWindowInput> & { s: number; e: number; steps: number }) {
  return ingestStepWindow(
    db,
    {
      userId,
      startTs: at(o.s),
      endTs: at(o.e),
      steps: o.steps,
      distanceM: o.distanceM ?? null,
      recordingMethod: o.recordingMethod ?? 'AUTOMATIC',
      dominantActivity: o.dominantActivity ?? 'WALKING',
      dataOrigin: 'com.google.android.gms',
    },
    at(240),
  );
}

describe('step ingestion and anti-cheat', () => {
  it('mints 0.5 Kamai per 1,000 steps of real walking', async () => {
    const u = await makeUser(db);
    // 15 min, 1,500 steps, 1.1 km: 100 steps/min, 4.4 km/h, 0.73 m per step
    const r = await ingest(u, { s: 0, e: 15, steps: 1500, distanceM: 1100 });
    expect(r.status).toBe('PROCESSED');
    expect(r.kamaiMinted).toBe('0.75');
    expect(await balanceOf(db, u)).toBe(75);
  });

  it('stops minting at the 10,000 step daily cap', async () => {
    const u = await makeUser(db);
    await ingest(u, { s: 0, e: 60, steps: 6000, distanceM: 4400 });
    const r = await ingest(u, { s: 60, e: 120, steps: 6000, distanceM: 4400 });
    expect(r.validatedSteps).toBe(4000);
    expect(r.dailyStepsCounted).toBe(10_000);
    const again = await ingestStepWindow(
      db,
      { userId: u, startTs: at(120), endTs: at(150), steps: 3000, recordingMethod: 'AUTOMATIC', dominantActivity: 'WALKING' },
      at(240),
    );
    expect(again.kamaiMinted).toBe('0.00');
    expect(await balanceOf(db, u)).toBe(510); // 5.00 from steps + 0.10 day-one streak bonus
  });

  it('flags a slow rickshaw that a speed limit alone would miss', async () => {
    const u = await makeUser(db);
    // 15 min at 10 km/h = 2,500 m, but only 300 jostle steps: 8.3 m per step, speed under 15 km/h
    const r = await ingest(u, { s: 0, e: 15, steps: 300, distanceM: 2500 });
    expect(r.status).toBe('FLAGGED');
    expect(r.flagReason).toBe('ERR_STRIDE_TOO_LONG');
    expect(r.kamaiMinted).toBe('0.00');
  });

  it.each([
    ['vehicle activity', { dominantActivity: 'IN_VEHICLE' as const, steps: 400 }, 'ERR_VEHICLE_ACTIVITY'],
    ['bicycle activity', { dominantActivity: 'ON_BICYCLE' as const, steps: 400 }, 'ERR_VEHICLE_ACTIVITY'],
    ['manual entry', { recordingMethod: 'MANUAL' as const, steps: 1000 }, 'ERR_MANUAL_ENTRY'],
    ['unknown source with no GPS to back it up', { recordingMethod: 'UNKNOWN' as const, steps: 1000 }, 'ERR_MANUAL_ENTRY'],
    ['cadence over 200/min', { steps: 4000 }, 'ERR_CADENCE_EXCEEDED'],
    ['speed over 15 km/h', { steps: 1500, distanceM: 5000 }, 'ERR_SPEED_EXCEEDED'],
    ['shaking in place', { steps: 1500, distanceM: 20 }, 'ERR_STRIDE_TOO_SHORT'],
  ])('flags %s', async (_name, extra, reason) => {
    const u = await makeUser(db);
    const r = await ingest(u, { s: 0, e: 15, ...extra });
    expect(r.flagReason).toBe(reason);
    expect(r.kamaiMinted).toBe('0.00');
    expect(await balanceOf(db, u)).toBe(0);
    // flagged windows are kept for telemetry
    const kept = await db.query('SELECT 1 FROM step_windows WHERE user_id = $1 AND NOT valid', [u]);
    expect(kept.rows.length).toBe(1);
  });

  it('accepts an unknown-source window when GPS distance backs it up', async () => {
    const u = await makeUser(db);
    const r = await ingest(u, { s: 0, e: 15, steps: 1500, distanceM: 1100, recordingMethod: 'UNKNOWN' as const });
    expect(r.status).toBe('PROCESSED');
  });

  it('rejects overlapping windows so a replay cannot mint twice', async () => {
    const u = await makeUser(db);
    await ingest(u, { s: 0, e: 15, steps: 1500, distanceM: 1100 });
    await expect(ingest(u, { s: 10, e: 25, steps: 1500, distanceM: 1100 })).rejects.toMatchObject({ code: 'ERR_WINDOW_OVERLAP' });
    await expect(ingest(u, { s: 0, e: 15, steps: 1500, distanceM: 1100 })).rejects.toMatchObject({ code: 'ERR_WINDOW_OVERLAP' });
    expect(await balanceOf(db, u)).toBe(75);
  });

  it('credits only the steps the ground covered backs up (shaking on the spot earns nothing)', async () => {
    const u = await makeUser(db);
    const shake = await ingest(u, { s: 0, e: 5, steps: 80, distanceM: 4 });
    expect(shake.validatedSteps).toBe(25); // 4 m / 0.4 + 15 slack
    const walk = await ingest(u, { s: 10, e: 15, steps: 100, distanceM: 80 });
    expect(walk.validatedSteps).toBe(100);
  });

  it('rejects future, stale and inverted windows', async () => {
    const u = await makeUser(db);
    await expect(ingest(u, { s: 300, e: 315, steps: 100 })).rejects.toMatchObject({ code: 'ERR_FUTURE_TIMESTAMP' });
    await expect(ingest(u, { s: 15, e: 0, steps: 100 })).rejects.toMatchObject({ code: 'ERR_BAD_WINDOW' });
    await expect(
      ingestStepWindow(
        db,
        { userId: u, startTs: new Date('2026-11-01T00:00:00Z'), endTs: new Date('2026-11-01T00:15:00Z'), steps: 100, recordingMethod: 'AUTOMATIC', dominantActivity: 'WALKING' },
        at(240),
      ),
    ).rejects.toMatchObject({ code: 'ERR_WINDOW_TOO_OLD' });
  });

  it('counts the daily cap per Dhaka calendar day, not per UTC day', async () => {
    const u = await makeUser(db);
    // 23:30 Dhaka on Dec 9 = 17:30 UTC; 00:30 Dhaka on Dec 10 = 18:30 UTC, same UTC day
    const late = (iso: string, mins = 60) => ({ s: new Date(iso), e: new Date(new Date(iso).getTime() + mins * 60_000) });
    const a = late('2026-12-09T17:30:00Z');
    const b = late('2026-12-09T18:30:00Z');
    const now = new Date('2026-12-09T20:00:00Z');
    const base = { userId: u, recordingMethod: 'AUTOMATIC' as const, dominantActivity: 'WALKING' as const, distanceM: 6000 };
    const r1 = await ingestStepWindow(db, { ...base, startTs: a.s, endTs: a.e, steps: 8000 }, now);
    const r2 = await ingestStepWindow(db, { ...base, startTs: b.s, endTs: b.e, steps: 8000 }, now);
    expect(r1.validatedSteps).toBe(8000);
    expect(r2.validatedSteps).toBe(8000); // new Dhaka day, cap resets
  });

  it('keeps the books consistent', async () => {
    expect(await auditLedger(db)).toEqual([]);
  });
});
