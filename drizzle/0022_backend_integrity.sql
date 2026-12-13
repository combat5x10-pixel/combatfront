ALTER TABLE messenger_turns ADD COLUMN intent_hash TEXT;
--> statement-breakpoint
ALTER TABLE player_registry_battles ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'legacy_unverified';
--> statement-breakpoint
ALTER TABLE player_registry_battles ADD COLUMN verification TEXT NOT NULL DEFAULT 'unverified';
--> statement-breakpoint
CREATE TABLE report_projection_outbox (
 uid TEXT NOT NULL, kind TEXT NOT NULL, report_id TEXT NOT NULL, consumer TEXT NOT NULL,
 source_hash TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
 next_attempt_at INTEGER NOT NULL DEFAULT 0, lease_until INTEGER NOT NULL DEFAULT 0, lease_token TEXT,
 updated_at INTEGER NOT NULL, error_code TEXT,
 PRIMARY KEY(uid,kind,report_id,consumer)
);
--> statement-breakpoint
CREATE INDEX report_projection_pending ON report_projection_outbox(uid,state,next_attempt_at,lease_until);
