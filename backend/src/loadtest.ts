// Concurrency test for the ledger. Creates N walkers and runs ad -> session -> steps -> end for each,
// C at a time, directly against Postgres. Every session end posts to the shared MINT account, which
// is the suspected bottleneck. Run on a throwaway database:
//   DATABASE_URL=... npm run loadtest -- 1000 50
import { randomUUID } from 'node:crypto';
import { devAds } from './ads.js';
import { pgDb } from './db-pg.js';
import { auditLedger, createOwnedAccount } from './ledger.js';
import { migrate } from './migrate.js';
import { endSession, startSession } from './sessions.js';
import { ingestStepWindow } from './steps.js';

const N = Number(process.argv[2] ?? 500);
const C = Number(process.argv[3] ?? 40);
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const db = pgDb(process.env.DATABASE_URL);
await migrate(db);

const lat: Record<string, number[]> = { start: [], steps: [], end: [] };
const timed = async <T>(k: string, f: () => Promise<T>) => {
  const t = performance.now();
  const r = await f();
  lat[k].push(performance.now() - t);
  return r;
};
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor((a.length * p) / 100))].toFixed(0);

const tag = randomUUID().slice(0, 8);
const ids: string[] = [];
for (let i = 0; i < N; i++) {
  const phone = `+88018${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  ids.push(await db.tx(async (q) => {
    const u = await q.query<{ user_id: string }>('INSERT INTO users(phone) VALUES ($1) RETURNING user_id', [phone]);
    await createOwnedAccount(q, 'USER_WALLET', u.rows[0].user_id);
    return u.rows[0].user_id;
  }));
}

const t0 = performance.now();
let next = 0;
let failures = 0;
async function worker() {
  while (next < N) {
    const i = next++;
    const userId = ids[i];
    const T = Date.now() - 40 * 60_000;
    try {
      const s = await timed('start', () => startSession(db, devAds, userId, `dev-ad-${tag}s${i}`, new Date(T)));
      await timed('steps', () => ingestStepWindow(db, {
        userId, sessionId: s.sessionId, startTs: new Date(T + 60_000), endTs: new Date(T + 11 * 60_000), steps: 1000,
        distanceM: 700, recordingMethod: 'AUTOMATIC', dominantActivity: 'WALKING',
      }, new Date(T + 12 * 60_000)));
      await timed('end', () => endSession(db, devAds, userId, `dev-ad-${tag}e${i}`, new Date(T + 13 * 60_000)));
    } catch (e) {
      failures++;
      if (failures <= 3) console.error('failure:', (e as Error).message);
    }
  }
}
await Promise.all(Array.from({ length: C }, worker));
const secs = (performance.now() - t0) / 1000;

console.log(`${N} walkers, ${C} at a time: ${secs.toFixed(1)} s, ${(N / secs).toFixed(1)} sessions/s, ${failures} failures`);
for (const k of Object.keys(lat)) console.log(`${k.padEnd(6)} p50 ${pct(lat[k], 50)} ms   p95 ${pct(lat[k], 95)} ms   p99 ${pct(lat[k], 99)} ms`);
const problems = await auditLedger(db);
console.log(problems.length === 0 ? 'ledger audit: ok' : `ledger audit: ${problems.length} problems\n${problems.slice(0, 3).join('\n')}`);
await db.close();
