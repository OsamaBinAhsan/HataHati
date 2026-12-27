import { RULES } from './config.js';
import type { Db } from './db.js';
import { AppError } from './db.js';
import { ownedAccount, post, systemAccount } from './ledger.js';
import { awardAfterSteps, tierFor } from './growth.js';
import { fromCents } from './money.js';

export type RecordingMethod = 'AUTOMATIC' | 'ACTIVE' | 'MANUAL' | 'UNKNOWN';
export type Activity = 'WALKING' | 'RUNNING' | 'STILL' | 'ON_BICYCLE' | 'IN_VEHICLE' | 'UNKNOWN';

export interface StepWindowInput {
  userId: string;
  startTs: Date;
  endTs: Date;
  steps: number;
  distanceM?: number | null; // from location fixes at the window ends; null when unavailable
  recordingMethod: RecordingMethod;
  dominantActivity: Activity;
  dataOrigin?: string | null; // package that wrote the Health Connect record
  /** When set, the window belongs to an open walk session and its Kamai is held until the session ends. */
  sessionId?: string;
}

export interface StepResult {
  status: 'PROCESSED' | 'FLAGGED';
  windowId: string;
  rawSteps: number;
  validatedSteps: number;
  kamaiMinted: string;
  flagReason: string | null;
  dailyStepsCounted: number;
  dailyStepCap: number;
  bonusKamai: string;
  streakDays: number;
  plus: boolean;
  credited: boolean;
}

/** Pure anti-cheat checks. Returns a flag reason, or null when the window looks like walking. */
export function flagReason(i: Omit<StepWindowInput, 'userId' | 'startTs' | 'endTs'> & { minutes: number }): string | null {
  // Typed-in steps never count. An "unknown" source (common in Health Connect) counts only when GPS distance
  // backs it up, so the stride check below can catch shaking and vehicles.
  if (i.recordingMethod === 'MANUAL') return 'ERR_MANUAL_ENTRY';
  if (i.recordingMethod === 'UNKNOWN' && i.distanceM == null) return 'ERR_MANUAL_ENTRY';
  if (i.dominantActivity === 'IN_VEHICLE' || i.dominantActivity === 'ON_BICYCLE') return 'ERR_VEHICLE_ACTIVITY';
  if (i.steps / i.minutes > RULES.maxCadenceSpm) return 'ERR_CADENCE_EXCEEDED';
  if (i.distanceM != null) {
    const kmh = i.distanceM / 1000 / (i.minutes / 60);
    if (kmh > RULES.maxSpeedKmh) return 'ERR_SPEED_EXCEEDED';
    if (i.steps >= RULES.minStepsForStrideCheck) {
      const stride = i.distanceM / i.steps;
      if (stride > RULES.maxStrideM) return 'ERR_STRIDE_TOO_LONG'; // far more ground than feet cover: slow vehicle
      if (stride < RULES.minStrideM) return 'ERR_STRIDE_TOO_SHORT'; // steps with no movement: shaking
    }
  }
  return null;
}

export async function ingestStepWindow(db: Db, input: StepWindowInput, now = new Date()): Promise<StepResult> {
  const { startTs, endTs } = input;
  const ms = endTs.getTime() - startTs.getTime();
  if (!Number.isFinite(ms) || ms <= 0) throw new AppError(422, 'ERR_BAD_WINDOW', 'end must be after start');
  if (ms > RULES.maxWindowHours * 3_600_000) throw new AppError(422, 'ERR_WINDOW_TOO_LONG');
  if (endTs.getTime() > now.getTime() + RULES.futureToleranceMs) throw new AppError(422, 'ERR_FUTURE_TIMESTAMP');
  if (startTs.getTime() < now.getTime() - RULES.maxWindowAgeDays * 86_400_000) throw new AppError(422, 'ERR_WINDOW_TOO_OLD');
  if (!Number.isInteger(input.steps) || input.steps < 0) throw new AppError(422, 'ERR_BAD_STEPS');

  const minutes = ms / 60_000;
  const reason = flagReason({ ...input, minutes });

  return db.tx(async (q) => {
    const wallet = await ownedAccount(q, 'USER_WALLET', input.userId);
    // Serialise all step writes for this user: the wallet row is the lock.
    await q.query('SELECT 1 FROM accounts WHERE account_id = $1 FOR UPDATE', [wallet]);

    const overlap = await q.query(
      'SELECT 1 FROM step_windows WHERE user_id = $1 AND start_ts < $3::timestamptz AND end_ts > $2::timestamptz LIMIT 1',
      [input.userId, startTs.toISOString(), endTs.toISOString()],
    );
    if (overlap.rows.length > 0) throw new AppError(409, 'ERR_WINDOW_OVERLAP', 'window overlaps an earlier sync');

    const used = await q.query<{ used: number }>(
      `SELECT COALESCE(SUM(validated_steps), 0)::int AS used FROM step_windows
        WHERE user_id = $1 AND valid
          AND (start_ts AT TIME ZONE '${RULES.timezone}')::date = ($2::timestamptz AT TIME ZONE '${RULES.timezone}')::date`,
      [input.userId, startTs.toISOString()],
    );
    const usedToday = Number(used.rows[0].used);

    if (input.sessionId) {
      const ses = await q.query<{ started_at: string }>(
        `SELECT started_at FROM walk_sessions WHERE session_id = $1 AND user_id = $2 AND status = 'ACTIVE'`,
        [input.sessionId, input.userId],
      );
      if (ses.rows.length === 0) throw new AppError(409, 'ERR_NO_SESSION', 'Watch an ad to start a walking session first');
      if (startTs.getTime() < new Date(ses.rows[0].started_at).getTime() - RULES.sessionStartSlackMs) {
        throw new AppError(422, 'ERR_OUTSIDE_SESSION', 'Steps from before the session started do not count');
      }
    }

    const tier = await tierFor(q, input.userId, now);
    const room = Math.max(0, tier.dailyStepCap - usedToday);
    // With GPS, the ground covered limits the steps: a phone shaken on the spot has steps but no distance.
    const reachable = input.distanceM == null ? Infinity : Math.floor(input.distanceM / RULES.minWalkStrideM) + RULES.distanceSlackSteps;
    const validated = reason ? 0 : Math.min(input.steps, room, reachable);
    // 1,000 steps = 1 Kamai (x2 on Plus), floored to 0.01.
    const mintCents = Math.floor((validated * 100 * tier.multiplier) / RULES.stepsPerKamai);

    const win = await q.query<{ window_id: string }>(
      `INSERT INTO step_windows(user_id, start_ts, end_ts, raw_steps, validated_steps, distance_m,
         recording_method, dominant_activity, data_origin, valid, flag_reason, kamai_minted, session_id, credited)
       VALUES ($1, $2::timestamptz, $3::timestamptz, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING window_id`,
      [
        input.userId, startTs.toISOString(), endTs.toISOString(), input.steps, validated,
        input.distanceM ?? null, input.recordingMethod, input.dominantActivity, input.dataOrigin ?? null,
        reason === null, reason, fromCents(mintCents), input.sessionId ?? null, !input.sessionId,
      ],
    );
    const windowId = win.rows[0].window_id;

    if (mintCents > 0 && !input.sessionId) {
      await post(q, {
        type: 'STEP_MINT',
        idempotencyKey: `step-window:${windowId}`,
        entries: [
          { accountId: await systemAccount(q, 'MINT'), amountCents: -mintCents },
          { accountId: wallet, amountCents: mintCents },
        ],
        ref: { windowId, steps: validated },
      });
    }

    const award = validated > 0 && !input.sessionId // session bonuses are paid when the session ends
      ? await awardAfterSteps(q, { userId: input.userId, wallet, startTs, stepsToday: usedToday + validated })
      : { bonusCents: 0, streakDays: 0 };

    return {
      status: reason ? 'FLAGGED' : 'PROCESSED',
      windowId,
      rawSteps: input.steps,
      validatedSteps: validated,
      kamaiMinted: fromCents(mintCents),
      flagReason: reason,
      dailyStepsCounted: usedToday + validated,
      dailyStepCap: tier.dailyStepCap,
      bonusKamai: fromCents(award.bonusCents),
      streakDays: award.streakDays,
      plus: tier.plus,
      credited: !input.sessionId,
    } satisfies StepResult;
  });
}
