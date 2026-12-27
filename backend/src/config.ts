// Business rules live here so they can be tuned from pilot data.
export const RULES = {
  stepsPerKamai: 2000, // 0.5 Kamai per 1,000 steps
  dailyStepCap: 10_000, // free tier; counted per Asia/Dhaka calendar day
  // Plus tier (paid): earns faster and has a higher daily cap.
  plusMultiplier: 2,
  plusDailyStepCap: 20_000,
  // Streak: reach streakMinSteps validated steps in a Dhaka day to extend the streak.
  streakMinSteps: 5_000,
  streakBonusPerDayCents: 10, // 0.10 Kamai per streak day...
  streakBonusMaxDays: 5, // ...up to 5 days (0.50 Kamai/day)
  weeklyVoucherLimit: 3,
  // Referral: both sides get the bonus once the new walker has this many validated steps.
  referralMinSteps: 5_000,
  referralBonusCents: 100,
  referralMaxRewardsPerUser: 20,
  referralWindowDays: 7, // a code can be applied this long after signup
  // Sessions
  sessionMaxHours: 3, // an open session older than this is abandoned and earns nothing
  sessionStartSlackMs: 60_000, // a step window may begin this long before the start ad finished
  maxCadenceSpm: 200, // steps per minute above which a window is flagged
  maxSpeedKmh: 15, // baseline speed governor from the spec
  // Distance per step. A walker covers roughly 0.5-1.0 m; a rickshaw covers many
  // metres per phone-jostle step. Starting values, to be tuned from labeled trips.
  minWalkStrideM: 0.4, // steps beyond distance / this (plus the slack) are shaking, not walking, and are not credited
  distanceSlackSteps: 15, // GPS lags a few seconds behind the feet
  maxStrideM: 1.8,
  minStrideM: 0.15,
  minStepsForStrideCheck: 100,
  maxWindowHours: 24,
  maxWindowAgeDays: 7,
  futureToleranceMs: 2 * 60_000,
  voucherTtlMinutes: 10,
  expiryRefundFeePct: 5,
  otpTtlMinutes: 5,
  otpMaxAttempts: 5,
  otpMaxRequestsPer10Min: 3,
  accessTokenTtlSeconds: 900,
  refreshTokenTtlDays: 30,
  timezone: 'Asia/Dhaka',
} as const;

export interface Secrets {
  jwt: string;
  voucher: string;
  otp: string;
}

export function loadSecrets(env = process.env): Secrets {
  const dev = env.NODE_ENV !== 'production';
  const pick = (name: string) => {
    const v = env[name];
    if (v && v.length >= 16) return v;
    if (dev) return `dev-only-${name.toLowerCase()}-secret-change-me`;
    throw new Error(`${name} must be set (16+ chars) in production`);
  };
  return { jwt: pick('JWT_SECRET'), voucher: pick('VOUCHER_SECRET'), otp: pick('OTP_SECRET') };
}
