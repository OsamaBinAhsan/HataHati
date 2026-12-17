-- Growth mechanics: streaks, referrals, Plus tier.
ALTER TABLE users
  ADD COLUMN referral_code     TEXT,
  ADD COLUMN referred_by       UUID REFERENCES users(user_id),
  ADD COLUMN referral_paid     BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN plus_until        TIMESTAMPTZ,
  ADD COLUMN streak_days       INT NOT NULL DEFAULT 0,
  ADD COLUMN last_streak_date  DATE;

UPDATE users SET referral_code = upper(substr(md5(user_id::text), 1, 8)) WHERE referral_code IS NULL;
ALTER TABLE users ALTER COLUMN referral_code SET DEFAULT upper(substr(md5(gen_random_uuid()::text), 1, 8));
ALTER TABLE users ALTER COLUMN referral_code SET NOT NULL;
CREATE UNIQUE INDEX users_referral_code ON users(referral_code);
CREATE INDEX users_referred_by ON users(referred_by) WHERE referred_by IS NOT NULL;
