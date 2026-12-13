-- Server verdicts for online battles: the Worker re-simulates the frozen order
-- log (moves + host application journal) and records the confirmed result.
-- The configuration and log are frozen at enqueue time; later room edits
-- cannot change the conditions of the check. One verdict per room code.
CREATE TABLE IF NOT EXISTS battle_verdicts (
 room_code TEXT PRIMARY KEY NOT NULL,
 status TEXT NOT NULL CHECK (status IN ('queued','running','confirmed','disputed','failed')),
 seed INTEGER NOT NULL,
 map_id TEXT NOT NULL,
 rules_version TEXT NOT NULL,
 host_side TEXT NOT NULL,
 blue_uid TEXT NOT NULL,
 red_uid TEXT NOT NULL,
 winner TEXT,
 reason TEXT,
 end_tick INTEGER,
 state_hash TEXT,
 blue_orders INTEGER NOT NULL DEFAULT 0,
 red_orders INTEGER NOT NULL DEFAULT 0,
 claimed_winner TEXT,
 claimed_reason TEXT,
 claimed_tick INTEGER,
 claimed_at INTEGER,
 detail TEXT,
 host_hash_match INTEGER,
 frozen TEXT NOT NULL,
 checkpoint TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0,
 lease_token TEXT NOT NULL DEFAULT '',
 attempts INTEGER NOT NULL DEFAULT 0,
 portions INTEGER NOT NULL DEFAULT 0,
 steps INTEGER NOT NULL DEFAULT 0,
 compute_ms INTEGER NOT NULL DEFAULT 0,
 submitted_by TEXT NOT NULL,
 queued_at INTEGER NOT NULL,
 started_at INTEGER,
 finished_at INTEGER,
 deadline_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS battle_verdicts_queue ON battle_verdicts(status, queued_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS battle_verdicts_finished ON battle_verdicts(finished_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS battle_verdicts_blue ON battle_verdicts(blue_uid);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS battle_verdicts_red ON battle_verdicts(red_uid);
