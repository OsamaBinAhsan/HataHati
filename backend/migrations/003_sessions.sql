-- Walk sessions: a rewarded ad starts one, a second rewarded ad ends it and credits the Kamai.
CREATE TABLE ad_views (
  token      TEXT PRIMARY KEY,           -- one-time proof that a rewarded ad was completed
  user_id    UUID NOT NULL REFERENCES users(user_id),
  purpose    TEXT NOT NULL CHECK (purpose IN ('START', 'END')),
  network    TEXT NOT NULL DEFAULT 'dev',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE walk_sessions (
  session_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(user_id),
  status         TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ENDED', 'ABANDONED')),
  started_at     TIMESTAMPTZ NOT NULL,
  ended_at       TIMESTAMPTZ,
  start_ad_token TEXT NOT NULL REFERENCES ad_views(token),
  end_ad_token   TEXT REFERENCES ad_views(token),
  steps          INT NOT NULL DEFAULT 0,
  kamai_minted   NUMERIC(14,2) NOT NULL DEFAULT 0,
  bonus_kamai    NUMERIC(14,2) NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX walk_sessions_one_active ON walk_sessions(user_id) WHERE status = 'ACTIVE';
CREATE INDEX walk_sessions_user ON walk_sessions(user_id, started_at);

ALTER TABLE step_windows
  ADD COLUMN session_id UUID REFERENCES walk_sessions(session_id),
  ADD COLUMN credited   BOOLEAN NOT NULL DEFAULT TRUE; -- FALSE while the session is open
CREATE INDEX step_windows_session ON step_windows(session_id) WHERE session_id IS NOT NULL;
