import { checkAd, consumeAd, type AdVerifier } from './ads.js';
import { RULES } from './config.js';
import type { Db } from './db.js';
import { AppError } from './db.js';
import { awardAfterSteps } from './growth.js';
import { ownedAccount, post, systemAccount } from './ledger.js';
import { fromCents, toCents } from './money.js';

export interface ActiveSession {
  sessionId: string;
  startedAt: string;
  steps: number;
  pendingKamai: string;
}

/** A session older than the limit counts as gone, the same rule that endSession applies, so the app never shows a walk it cannot end. */
export async function activeSession(db: Db | { query: Db['query'] }, userId: string, now = new Date()): Promise<ActiveSession | null> {
  const cutoff = new Date(now.getTime() - RULES.sessionMaxHours * 3_600_000).toISOString();
  const s = await db.query<{ session_id: string; started_at: string }>(
    `SELECT session_id, started_at FROM walk_sessions WHERE user_id = $1 AND status = 'ACTIVE' AND started_at >= $2::timestamptz`,
    [userId, cutoff],
  );
  if (s.rows.length === 0) return null;
  const t = await db.query<{ steps: number; pending: string }>(
    `SELECT COALESCE(SUM(validated_steps), 0)::int AS steps, COALESCE(SUM(kamai_minted), 0)::text AS pending
       FROM step_windows WHERE session_id = $1 AND valid`,
    [s.rows[0].session_id],
  );
  return {
    sessionId: s.rows[0].session_id,
    startedAt: new Date(s.rows[0].started_at).toISOString(),
    steps: Number(t.rows[0].steps),
    pendingKamai: fromCents(toCents(t.rows[0].pending)),
  };
}

/** Step 1: the walker finished a rewarded ad, so a session opens. */
export async function startSession(db: Db, ads: AdVerifier, userId: string, adToken: string, now = new Date()) {
  await checkAd(ads, userId, 'START', adToken);
  return db.tx(async (q) => {
    const wallet = await ownedAccount(q, 'USER_WALLET', userId);
    await q.query('SELECT 1 FROM accounts WHERE account_id = $1 FOR UPDATE', [wallet]); // serialise per user
    await abandonStale(q, userId, now);
    const open = await q.query('SELECT 1 FROM walk_sessions WHERE user_id = $1 AND status = $2', [userId, 'ACTIVE']);
    if (open.rows.length > 0) throw new AppError(409, 'ERR_SESSION_ACTIVE', 'You already have a session running');
    await consumeAd(q, ads.network, userId, 'START', adToken);
    const r = await q.query<{ session_id: string }>(
      `INSERT INTO walk_sessions(user_id, started_at, start_ad_token) VALUES ($1, $2::timestamptz, $3) RETURNING session_id`,
      [userId, now.toISOString(), adToken],
    );
    return { sessionId: r.rows[0].session_id, startedAt: now.toISOString() };
  });
}

/** Step 2: the walker finished a second rewarded ad, so the session closes and its Kamai is credited. */
export async function endSession(db: Db, ads: AdVerifier, userId: string, adToken: string, now = new Date()) {
  await checkAd(ads, userId, 'END', adToken);
  return db.tx(async (q) => {
    const wallet = await ownedAccount(q, 'USER_WALLET', userId);
    await q.query('SELECT 1 FROM accounts WHERE account_id = $1 FOR UPDATE', [wallet]);
    await abandonStale(q, userId, now);
    const s = await q.query<{ session_id: string; started_at: string }>(
      `SELECT session_id, started_at FROM walk_sessions WHERE user_id = $1 AND status = 'ACTIVE'`,
      [userId],
    );
    if (s.rows.length === 0) throw new AppError(409, 'ERR_NO_SESSION', 'No session is running (it may have timed out)');
    const { session_id: sessionId, started_at } = s.rows[0];
    await consumeAd(q, ads.network, userId, 'END', adToken);

    const t = await q.query<{ steps: number; cents: string }>(
      `SELECT COALESCE(SUM(validated_steps), 0)::int AS steps, COALESCE(SUM(kamai_minted * 100), 0)::numeric(14,0)::text AS cents
         FROM step_windows WHERE session_id = $1 AND valid AND NOT credited`,
      [sessionId],
    );
    const steps = Number(t.rows[0].steps);
    const cents = Number(t.rows[0].cents);
    if (cents > 0) {
      await post(q, {
        type: 'SESSION_MINT',
        idempotencyKey: `session:${sessionId}`,
        entries: [
          { accountId: await systemAccount(q, 'MINT'), amountCents: -cents },
          { accountId: wallet, amountCents: cents },
        ],
        ref: { sessionId, steps },
      });
    }
    await q.query('UPDATE step_windows SET credited = TRUE WHERE session_id = $1', [sessionId]);

    let bonus = { bonusCents: 0, streakDays: 0 };
    if (steps > 0) {
      const day = await q.query<{ used: number }>(
        `SELECT COALESCE(SUM(validated_steps), 0)::int AS used FROM step_windows
          WHERE user_id = $1 AND valid AND credited
            AND (start_ts AT TIME ZONE '${RULES.timezone}')::date = ($2::timestamptz AT TIME ZONE '${RULES.timezone}')::date`,
        [userId, started_at],
      );
      bonus = await awardAfterSteps(q, { userId, wallet, startTs: new Date(started_at), stepsToday: Number(day.rows[0].used) });
    }
    await q.query(
      `UPDATE walk_sessions SET status = 'ENDED', ended_at = $2::timestamptz, end_ad_token = $3, steps = $4, kamai_minted = $5, bonus_kamai = $6
        WHERE session_id = $1`,
      [sessionId, now.toISOString(), adToken, steps, fromCents(cents), fromCents(bonus.bonusCents)],
    );
    const bal = await q.query<{ balance: string }>('SELECT balance FROM accounts WHERE account_id = $1', [wallet]);
    return {
      sessionId, steps, kamaiMinted: fromCents(cents), bonusKamai: fromCents(bonus.bonusCents),
      streakDays: bonus.streakDays, balance: bal.rows[0].balance,
      durationMinutes: Math.round((now.getTime() - new Date(started_at).getTime()) / 60_000),
    };
  });
}

/** A session left open past the limit earns nothing: its windows stop counting and are marked. */
async function abandonStale(q: Parameters<Parameters<Db['tx']>[0]>[0], userId: string | null, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - RULES.sessionMaxHours * 3_600_000).toISOString();
  const stale = await q.query<{ session_id: string }>(
    `UPDATE walk_sessions SET status = 'ABANDONED', ended_at = $2::timestamptz
      WHERE status = 'ACTIVE' AND started_at < $1::timestamptz AND ($3::uuid IS NULL OR user_id = $3::uuid)
      RETURNING session_id`,
    [cutoff, now.toISOString(), userId],
  );
  for (const r of stale.rows) {
    await q.query(
      `UPDATE step_windows SET valid = FALSE, flag_reason = 'ERR_SESSION_ABANDONED', validated_steps = 0, kamai_minted = 0 WHERE session_id = $1`,
      [r.session_id],
    );
  }
  return stale.rows.length;
}

export const abandonStaleSessions = (db: Db, now = new Date()) => db.tx((q) => abandonStale(q, null, now));
