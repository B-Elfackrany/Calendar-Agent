-- M4 schema. Idempotent: re-applied on every boot via db.exec().
-- When porting to Postgres, convert INTEGER timestamps to TIMESTAMPTZ.

CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  email       TEXT UNIQUE NOT NULL,
  timezone    TEXT NOT NULL,
  locale      TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS google_connections (
  user_id            TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  access_token_enc   TEXT NOT NULL,
  refresh_token_enc  TEXT,
  scope              TEXT NOT NULL,
  expiry_ms          INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  sid         TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS raw_messages (
  id           TEXT PRIMARY KEY,
  user_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
  source_type  TEXT NOT NULL,
  raw_text     TEXT NOT NULL,
  page_title   TEXT,
  page_url     TEXT,
  created_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_raw_messages_text_created ON raw_messages(raw_text, created_at);
CREATE INDEX IF NOT EXISTS idx_raw_messages_user ON raw_messages(user_id);

CREATE TABLE IF NOT EXISTS extracted_events (
  id                TEXT PRIMARY KEY,
  raw_message_id    TEXT NOT NULL REFERENCES raw_messages(id) ON DELETE CASCADE,
  extracted_json    TEXT NOT NULL,
  normalized_json   TEXT NOT NULL,
  final_confidence  REAL NOT NULL,
  status            TEXT NOT NULL,
  created_at        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_extracted_events_raw ON extracted_events(raw_message_id);
CREATE INDEX IF NOT EXISTS idx_extracted_events_status ON extracted_events(status);

CREATE TABLE IF NOT EXISTS calendar_insertions (
  id                  TEXT PRIMARY KEY,
  extracted_event_id  TEXT UNIQUE NOT NULL REFERENCES extracted_events(id) ON DELETE CASCADE,
  google_event_id     TEXT NOT NULL,
  calendar_id         TEXT NOT NULL,
  html_link           TEXT NOT NULL,
  inserted_at         INTEGER NOT NULL
);
