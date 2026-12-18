-- The Academy's shared school of AI commander lessons (owner decision of
-- 18 December 2026). One school per account with an optimistic version; every
-- adopted school revision is kept; one evidence row per counted battle gives
-- idempotency and the daily limit of client-reported training battles.
CREATE TABLE IF NOT EXISTS ai_school (
 uid TEXT PRIMARY KEY NOT NULL,
 version INTEGER NOT NULL CHECK(version>=1),
 payload TEXT NOT NULL,
 updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ai_school_revisions (
 uid TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>=1),
 payload TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 PRIMARY KEY(uid,revision)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ai_school_evidence (
 uid TEXT NOT NULL,
 battle_id TEXT NOT NULL,
 source TEXT NOT NULL CHECK(source IN ('server','client')),
 commander TEXT NOT NULL,
 day INTEGER NOT NULL,
 marks TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 PRIMARY KEY(uid,battle_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_school_evidence_day ON ai_school_evidence(uid,source,day);
