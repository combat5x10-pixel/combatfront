CREATE TABLE IF NOT EXISTS academy_accounts (
  uid TEXT PRIMARY KEY NOT NULL,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

-- Immutable originals removed from the active profile, scoped to their owner.
CREATE TABLE IF NOT EXISTS academy_history (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  archived_at INTEGER NOT NULL,
  UNIQUE(uid, kind, id)
);
CREATE INDEX IF NOT EXISTS academy_history_owner_page ON academy_history(uid, seq);
CREATE INDEX IF NOT EXISTS academy_history_owner_kind_page ON academy_history(uid, kind, seq);
