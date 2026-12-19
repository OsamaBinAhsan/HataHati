import { RULES } from './config.js';
import type { Db } from './db.js';
import { AppError } from './db.js';
import { ownedAccount, post, systemAccount } from './ledger.js';

/** Daily quests. Progress is worked out from what the server already knows, so there is nothing to cheat by sending. */
export const QUESTS = [
  { id: 'steps3k', kind: 'steps', target: 3000, cents: 50 },
  { id: 'steps8k', kind: 'steps', target: 8000, cents: 80 },
  { id: 'walks2', kind: 'walks', target: 2, cents: 50 },
  { id: 'cafe', kind: 'redeem', target: 1, cents: 70 },
] as const;

const DAY = `(now() AT TIME ZONE '${RULES.timezone}')::date`;

async function progress(db: Db, userId: string): Promise<{ day: string; steps: number; walks: number; redeem: number; claimed: Set<string> }> {
  const r = await db.query<{ day: string; steps: number; walks: number; redeem: number }>(
    `SELECT ${DAY}::text AS day,
       (SELECT COALESCE(SUM(validated_steps), 0)::int FROM step_windows WHERE user_id = $1 AND valid
          AND (start_ts AT TIME ZONE '${RULES.timezone}')::date = ${DAY}) AS steps,
       (SELECT COUNT(*)::int FROM walk_sessions WHERE user_id = $1 AND status = 'ENDED'
          AND (ended_at AT TIME ZONE '${RULES.timezone}')::date = ${DAY}) AS walks,
       (SELECT COUNT(*)::int FROM vouchers WHERE user_id = $1 AND status = 'REDEEMED'
          AND (redeemed_at AT TIME ZONE '${RULES.timezone}')::date = ${DAY}) AS redeem`,
    [userId],
  );
  const day = r.rows[0].day;
  const c = await db.query<{ k: string }>('SELECT idempotency_key AS k FROM transactions WHERE idempotency_key LIKE $1', [`quest:${userId}:${day}:%`]);
  return { day, steps: Number(r.rows[0].steps), walks: Number(r.rows[0].walks), redeem: Number(r.rows[0].redeem), claimed: new Set(c.rows.map((x) => x.k.split(':')[3])) };
}

const have = (p: { steps: number; walks: number; redeem: number }, kind: string) => (kind === 'steps' ? p.steps : kind === 'walks' ? p.walks : p.redeem);

export async function questsToday(db: Db, userId: string) {
  const p = await progress(db, userId);
  return QUESTS.map((q) => ({
    id: q.id, kind: q.kind, target: q.target, bonus_kamai: (q.cents / 100).toFixed(2),
    progress: Math.min(q.target, have(p, q.kind)), done: have(p, q.kind) >= q.target, claimed: p.claimed.has(q.id),
  }));
}

export async function claimQuest(db: Db, userId: string, id: string) {
  const q = QUESTS.find((x) => x.id === id);
  if (!q) throw new AppError(404, 'ERR_NO_QUEST', 'No such quest');
  const p = await progress(db, userId);
  if (have(p, q.kind) < q.target) throw new AppError(409, 'ERR_QUEST_NOT_DONE', 'Finish the quest first');
  return db.tx(async (t) => {
    const wallet = await ownedAccount(t, 'USER_WALLET', userId);
    const r = await post(t, {
      type: 'QUEST_BONUS',
      idempotencyKey: `quest:${userId}:${p.day}:${q.id}`,
      entries: [{ accountId: await systemAccount(t, 'MINT'), amountCents: -q.cents }, { accountId: wallet, amountCents: q.cents }],
      ref: { quest: q.id, day: p.day },
    });
    return { claimed: !r.duplicate, bonus_kamai: (q.cents / 100).toFixed(2) };
  });
}

/** This week's (Monday to Sunday, Dhaka time) walkers by steps. Names are shown as "Walker" plus part of the invite code. */
export async function leagueWeek(db: Db, userId: string) {
  const top = await db.query<{ user_id: string; code: string; steps: number }>(
    `SELECT u.user_id, upper(substr(u.referral_code, 1, 4)) AS code, SUM(w.validated_steps)::int AS steps
       FROM step_windows w JOIN users u USING (user_id)
      WHERE w.valid AND u.deleted_at IS NULL
        AND (w.start_ts AT TIME ZONE '${RULES.timezone}')::date >= date_trunc('week', ${DAY})::date
      GROUP BY u.user_id, u.referral_code ORDER BY steps DESC, u.user_id LIMIT 50`,
  );
  const rows = top.rows.map((r, i) => ({ rank: i + 1, name: `Walker ${r.code}`, steps: Number(r.steps), you: r.user_id === userId }));
  const mine = rows.find((r) => r.you);
  const campuses = await db.query<{ campus: string; steps: number; walkers: number }>(
    `SELECT u.campus, SUM(w.validated_steps)::int AS steps, COUNT(DISTINCT u.user_id)::int AS walkers
       FROM step_windows w JOIN users u USING (user_id)
      WHERE w.valid AND u.deleted_at IS NULL AND u.campus IS NOT NULL
        AND (w.start_ts AT TIME ZONE '${RULES.timezone}')::date >= date_trunc('week', ${DAY})::date
      GROUP BY u.campus ORDER BY steps DESC LIMIT 8`,
  );
  const me = await db.query<{ campus: string | null }>('SELECT campus FROM users WHERE user_id = $1', [userId]);
  return {
    week_start: await weekStart(db), rows: rows.slice(0, 20), you: mine ? { rank: mine.rank, steps: mine.steps } : null, size: rows.length,
    campuses: campuses.rows.map((c) => ({ campus: c.campus, steps: Number(c.steps), walkers: Number(c.walkers) })), my_campus: me.rows[0]?.campus ?? null,
  };
}
async function weekStart(db: Db) {
  return (await db.query<{ d: string }>(`SELECT date_trunc('week', ${DAY})::date::text AS d`)).rows[0].d;
}

export const CAMPUSES = ['NSU', 'IUB', 'BRAC', 'UIU', 'AIUB', 'Other'] as const;
export async function setCampus(db: Db, userId: string, campus: string) {
  if (!(CAMPUSES as readonly string[]).includes(campus)) throw new AppError(400, 'ERR_BAD_CAMPUS', 'Unknown campus');
  await db.query('UPDATE users SET campus = $2 WHERE user_id = $1', [userId, campus]);
  return { campus };
}
