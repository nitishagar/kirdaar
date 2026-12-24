CREATE TABLE IF NOT EXISTS profile (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  resume_token TEXT UNIQUE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profile_expires ON profile(expires_at);

CREATE TABLE IF NOT EXISTS progress (
  profile_id TEXT NOT NULL,
  story_id TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 0,
  lines_read INTEGER NOT NULL DEFAULT 0,
  words_read INTEGER NOT NULL DEFAULT 0,
  pages_read INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, story_id)
);

CREATE TABLE IF NOT EXISTS recall (
  profile_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  story_id TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  interval_days REAL NOT NULL,
  ease REAL NOT NULL,
  reps INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_recall_due ON recall(profile_id, due_at);

CREATE TABLE IF NOT EXISTS reservation (
  idem_key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  est_paise INTEGER NOT NULL,
  actual_paise INTEGER,
  state TEXT NOT NULL,
  generation INTEGER NOT NULL DEFAULT 1,
  called_at INTEGER,
  expires_at INTEGER NOT NULL,
  scopes TEXT
);
CREATE INDEX IF NOT EXISTS idx_reservation_expires ON reservation(state, expires_at);

CREATE TABLE IF NOT EXISTS budget (
  scope TEXT PRIMARY KEY,
  spent_paise INTEGER NOT NULL DEFAULT 0,
  cap_paise INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quota_hold (
  token TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  day TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_quota_hold_state ON quota_hold(state, expires_at);

CREATE TABLE IF NOT EXISTS quota (
  profile_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  day TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  cap INTEGER NOT NULL,
  PRIMARY KEY (profile_id, kind, day)
);

CREATE TABLE IF NOT EXISTS ip_day (
  ip_hash TEXT NOT NULL,
  day TEXT NOT NULL,
  profiles INTEGER NOT NULL DEFAULT 0,
  paid_calls INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (ip_hash, day)
);

CREATE TABLE IF NOT EXISTS job (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  payload TEXT,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cache_meta (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  ref TEXT,
  meta TEXT,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cache_lock (
  key TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
