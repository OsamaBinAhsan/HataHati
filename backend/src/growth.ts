import { RULES } from './config.js';
import type { Db, Queryable } from './db.js';
import { AppError } from './db.js';
import { post, systemAccount } from './ledger.js';
import { fromCents } from './money.js';

export interface Tier {
  plus: boolean;
  multiplier: number;
  dailyStepCap: number;
}

export async function tierFor(q: Queryable, userId: string, now = new Date()): Promise<Tier> {
  const r = await q.query<{ plus: boolean }>(
    'SELECT COALESCE(plus_until > $2::timestamptz, FALSE) AS plus FROM users WHERE user_id = $1',
    [userId, now.toISOString()],
  );
  const plus = r.rows[0]?.plus === true;
  return plus
    ? { plus, multiplier: RULES.plusMultiplier, dailyStepCap: RULES.plusDailyStepCap }
    : { plus, multiplier: 1, dailyStepCap: RULES.dailyStepCap };
}

/** Extends Plus by `days`, from today or from the current expiry, whichever is later. Payment is not built yet: call this from an admin script. */
export async function grantPlus(db: Db, userId: string, days: number, now = new Date()): Promise<Date> {
  if (!Number.isInteger(days) || days <= 0) throw new AppError(422, 'ERR_BAD_DAYS');
  const r = await db.query<{ plus_until: string }>(
    `UPDATE users SET plus_until = GREATEST(COALESCE(plus_until, $2::timestamptz), $2::timestamptz) + make_interval(days => $3)
      WHERE user_id = $1 AND role = 'USER' RETURNING plus_until`,
    [userId, now.toISOString(), days],
  );
  if (r.rows.length === 0) throw new AppError(404, 'ERR_USER_NOT_FOUND');
  return new Date(r.rows[0].plus_until);
}

export interface AwardResult {
  bonusCents: number;
  streakDays: number;
}

/**
 * Runs inside the step-ingest transaction (the wallet row is already locked).
 * Awards the daily streak bonus and, once, the referral bonus.
 */
export async function awardAfterSteps(
  q: Queryable,
  a: { userId: string; wallet: string; startTs: Date; stepsToday: number },
): Promise<AwardResult> {
  let bonusCents = 0;
  const u = await q.query<{ streak_days: number; gap: number | null; day: string; referred_by: string | null; referral_paid: boolean }>(
    `SELECT streak_days, referred_by, referral_paid,
            (($2::timestamptz AT TIME ZONE '${RULES.timezone}')::date)::text AS day,
            ((($2::timestamptz AT TIME ZONE '${RULES.timezone}')::date) - last_streak_date) AS gap
       FROM users WHERE user_id = $1 FOR UPDATE`,
    [a.userId, a.startTs.toISOString()],
  );
  const row = u.rows[0];
  let streak = Number(row.streak_days);

  if (a.stepsToday >= RULES.streakMinSteps && (row.gap === null || Number(row.gap) > 0)) {
    streak = row.gap !== null && Number(row.gap) === 1 ? streak + 1 : 1;
    await q.query('UPDATE users SET streak_days = $2, last_streak_date = $3::date WHERE user_id = $1', [a.userId, streak, row.day]);
    const cents = Math.min(streak, RULES.streakBonusMaxDays) * RULES.streakBonusPerDayCents;
    await post(q, {
      type: 'STREAK_BONUS',
      idempotencyKey: `streak:${a.userId}:${row.day}`,
      entries: [
        { accountId: await systemAccount(q, 'MINT'), amountCents: -cents },
        { accountId: a.wallet, amountCents: cents },
      ],
      ref: { day: row.day, streak },
    });
    bonusCents += cents;
  }

  if (row.referred_by && !row.referral_paid) {
    const life = await q.query<{ n: number }>(
      'SELECT COALESCE(SUM(validated_steps), 0)::int AS n FROM step_windows WHERE user_id = $1 AND valid',
      [a.userId],
    );
    if (Number(life.rows[0].n) >= RULES.referralMinSteps) {
      await q.query('UPDATE users SET referral_paid = TRUE WHERE user_id = $1', [a.userId]);
      const paid = await q.query<{ n: number }>(
        'SELECT COUNT(*)::int AS n FROM users WHERE referred_by = $1 AND referral_paid AND user_id <> $2',
        [row.referred_by, a.userId],
      );
      const referrerWallet = await q.query<{ account_id: string }>(
        `SELECT account_id FROM accounts WHERE kind = 'USER_WALLET' AND owner_id = $1`,
        [row.referred_by],
      );
      const rewardReferrer = Number(paid.rows[0].n) < RULES.referralMaxRewardsPerUser && referrerWallet.rows.length > 0;
      const b = RULES.referralBonusCents;
      const entries = [
        { accountId: await systemAccount(q, 'MINT'), amountCents: rewardReferrer ? -2 * b : -b },
        { accountId: a.wallet, amountCents: b },
      ];
      if (rewardReferrer) entries.push({ accountId: referrerWallet.rows[0].account_id, amountCents: b });
      await post(q, {
        type: 'REFERRAL_BONUS',
        idempotencyKey: `referral:${a.userId}`,
        entries,
        ref: { referee: a.userId, referrer: row.referred_by, referrerRewarded: rewardReferrer },
      });
      bonusCents += b;
    }
  }
  return { bonusCents, streakDays: streak };
}

/** Links a new walker to the walker who invited them. Unknown or invalid codes fail with one generic error. */
export async function applyReferral(q: Queryable, userId: string, rawCode: string, now = new Date()): Promise<void> {
  const code = rawCode.trim().toUpperCase();
  const bad = () => new AppError(422, 'ERR_REFERRAL_INVALID', 'That invite code cannot be used');
  const me = await q.query<{ referred_by: string | null; created_at: string; role: string }>(
    'SELECT referred_by, created_at, role FROM users WHERE user_id = $1 FOR UPDATE',
    [userId],
  );
  const m = me.rows[0];
  if (!m || m.role !== 'USER' || m.referred_by) throw bad();
  if (now.getTime() - new Date(m.created_at).getTime() > RULES.referralWindowDays * 86_400_000) throw bad();
  const ref = await q.query<{ user_id: string; referred_by: string | null }>(
    `SELECT user_id, referred_by FROM users WHERE referral_code = $1 AND role = 'USER'`,
    [code],
  );
  const r = ref.rows[0];
  if (!r || r.user_id === userId || r.referred_by === userId) throw bad(); // no self or two-person loops
  await q.query('UPDATE users SET referred_by = $2 WHERE user_id = $1', [userId, r.user_id]);
}

export async function growthSummary(db: Db, userId: string, now = new Date()) {
  const t = await tierFor(db, userId, now);
  const u = await db.query<{
    referral_code: string; streak_days: number; plus_until: string | null; today: string; last: string | null;
  }>(
    `SELECT referral_code, streak_days, plus_until, last_streak_date::text AS last,
            ((($1::timestamptz) AT TIME ZONE '${RULES.timezone}')::date)::text AS today
       FROM users WHERE user_id = $2`,
    [now.toISOString(), userId],
  );
  const paid = await db.query<{ n: number }>(
    'SELECT COUNT(*)::int AS n FROM users WHERE referred_by = $1 AND referral_paid',
    [userId],
  );
  const x = u.rows[0];
  const yesterday = new Date(new Date(`${x.today}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
  const alive = x.last === x.today || x.last === yesterday; // otherwise the streak has lapsed
  return {
    tier: t,
    referral_code: x.referral_code,
    referrals_rewarded: Number(paid.rows[0].n),
    referral_bonus_kamai: fromCents(RULES.referralBonusCents),
    streak_days: alive ? Number(x.streak_days) : 0,
    streak_done_today: x.last === x.today,
    plus_until: x.plus_until,
  };
}
