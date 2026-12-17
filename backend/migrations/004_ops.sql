-- Operations and security: suspension, admin audit trail, refresh tokens, verified ad receipts.
ALTER TABLE users
  ADD COLUMN suspended        BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN suspended_reason TEXT;

CREATE TABLE admin_actions (
  id         BIGSERIAL PRIMARY KEY,
  actor      TEXT NOT NULL,
  action     TEXT NOT NULL,
  target     TEXT,
  detail     JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE refresh_tokens (
  token_hash TEXT PRIMARY KEY,           -- sha256 of the token; the token itself is never stored
  user_id    UUID NOT NULL REFERENCES users(user_id),
  family_id  UUID NOT NULL,              -- one family per login; reuse of a spent token revokes the family
  expires_at TIMESTAMPTZ NOT NULL,
  used       BOOLEAN NOT NULL DEFAULT FALSE,
  revoked    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_family ON refresh_tokens(family_id);
CREATE INDEX refresh_tokens_user ON refresh_tokens(user_id);

-- Written only by the ad network's signed callback (see admob.ts). A session can start or end
-- only with a transaction id that appears here for that user and purpose.
CREATE TABLE ad_receipts (
  transaction_id TEXT PRIMARY KEY,
  user_id        UUID NOT NULL REFERENCES users(user_id),
  purpose        TEXT NOT NULL CHECK (purpose IN ('START', 'END')),
  network        TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
