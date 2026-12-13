-- A completed paid discussion turn survives the next server quantum.
-- Final journal entries and task completion remove this temporary checkpoint.
CREATE TABLE IF NOT EXISTS tactical_coaching_continuations (
 uid TEXT NOT NULL,
 id TEXT NOT NULL,
 payload TEXT NOT NULL,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(uid,id)
);
