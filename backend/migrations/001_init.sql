-- HataHati MVP schema. Amounts are Kamai with 2 decimals.
-- Ledger rule: every transaction's entries sum to zero; account.balance is a cache of SUM(entries).

CREATE TABLE merchants (
  merchant_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name TEXT NOT NULL,
  address_text  TEXT NOT NULL,
  commission_rate NUMERIC(4,2) NOT NULL DEFAULT 10.00,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  user_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone       TEXT UNIQUE NOT NULL,
  role        TEXT NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'MERCHANT')),
  merchant_id UUID REFERENCES merchants(merchant_id),
  university  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((role = 'MERCHANT') = (merchant_id IS NOT NULL))
);

CREATE TABLE accounts (
  account_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       TEXT NOT NULL CHECK (kind IN
             ('USER_WALLET', 'MINT', 'ESCROW', 'MERCHANT_REDEEMED', 'PLATFORM_FEE')),
  owner_id   UUID,                        -- user_id for wallets, merchant_id for merchant accounts
  balance    NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- only user wallets are barred from going negative (MINT is negative by design)
  CHECK (kind <> 'USER_WALLET' OR balance >= 0),
  CHECK ((kind IN ('USER_WALLET', 'MERCHANT_REDEEMED')) = (owner_id IS NOT NULL))
);
CREATE UNIQUE INDEX accounts_system_kind ON accounts(kind) WHERE owner_id IS NULL;
CREATE UNIQUE INDEX accounts_owner_kind  ON accounts(kind, owner_id) WHERE owner_id IS NOT NULL;

INSERT INTO accounts(kind) VALUES ('MINT'), ('ESCROW'), ('PLATFORM_FEE');

CREATE TABLE transactions (
  txn_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type            TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  ref             JSONB NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ledger_entries (
  entry_id   BIGSERIAL PRIMARY KEY,
  txn_id     UUID NOT NULL REFERENCES transactions(txn_id),
  account_id UUID NOT NULL REFERENCES accounts(account_id),
  amount     NUMERIC(14,2) NOT NULL CHECK (amount <> 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ledger_entries_account ON ledger_entries(account_id, created_at);
CREATE INDEX ledger_entries_txn ON ledger_entries(txn_id);

CREATE TABLE step_windows (
  window_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(user_id),
  start_ts        TIMESTAMPTZ NOT NULL,
  end_ts          TIMESTAMPTZ NOT NULL,
  raw_steps       INT NOT NULL CHECK (raw_steps >= 0),
  validated_steps INT NOT NULL CHECK (validated_steps >= 0),
  distance_m      NUMERIC(10,2),
  recording_method TEXT NOT NULL,
  dominant_activity TEXT NOT NULL,
  data_origin     TEXT,
  valid           BOOLEAN NOT NULL,
  flag_reason     TEXT,
  kamai_minted    NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_ts > start_ts)
);
CREATE INDEX step_windows_user_time ON step_windows(user_id, start_ts);

CREATE TABLE offers (
  offer_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id  UUID NOT NULL REFERENCES merchants(merchant_id),
  title        TEXT NOT NULL,
  cost_kamai   NUMERIC(8,2) NOT NULL CHECK (cost_kamai > 0),
  ref_value_bdt NUMERIC(8,2) NOT NULL DEFAULT 0, -- what one voucher is worth to the user, for liability reports
  active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE vouchers (
  voucher_id  UUID PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES users(user_id),
  offer_id    UUID NOT NULL REFERENCES offers(offer_id),
  merchant_id UUID NOT NULL REFERENCES merchants(merchant_id),
  cost_kamai  NUMERIC(8,2) NOT NULL,
  status      TEXT NOT NULL DEFAULT 'GENERATED' CHECK (status IN ('GENERATED', 'REDEEMED', 'EXPIRED')),
  short_code  TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  redeemed_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- a 6-digit code is unique only among vouchers still live for that merchant
CREATE UNIQUE INDEX vouchers_live_code ON vouchers(merchant_id, short_code) WHERE status = 'GENERATED';
CREATE INDEX vouchers_user ON vouchers(user_id, created_at);
CREATE INDEX vouchers_expiry ON vouchers(expires_at) WHERE status = 'GENERATED';

CREATE TABLE otp_codes (
  otp_id     BIGSERIAL PRIMARY KEY,
  phone      TEXT NOT NULL,
  code_hash  TEXT NOT NULL,
  attempts   INT NOT NULL DEFAULT 0,
  used       BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX otp_phone_time ON otp_codes(phone, created_at);
