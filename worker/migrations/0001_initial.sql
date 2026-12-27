-- Secrets and codes are stored only as SHA-256 hashes. Times are Unix milliseconds.
-- AUTOINCREMENT: ids are never reused, because the request limits are counted per id.
CREATE TABLE watches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  secret_hash TEXT NOT NULL UNIQUE,
  fcm_token TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE pcs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  watch_id INTEGER NOT NULL REFERENCES watches (id) ON DELETE CASCADE,
  secret_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE INDEX pcs_watch_id ON pcs (watch_id);

-- At most one valid code per watch; a new one replaces the old one.
CREATE TABLE pairing_codes (
  watch_id INTEGER PRIMARY KEY REFERENCES watches (id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL
);
