CREATE TABLE institution_scheduler_trials (
 id TEXT PRIMARY KEY NOT NULL,
 uid TEXT NOT NULL,
 started_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 cap_microusd INTEGER NOT NULL CHECK(cap_microusd BETWEEN 0 AND 250000),
 reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved>=0),
 spent INTEGER NOT NULL DEFAULT 0 CHECK(spent>=0),
 status TEXT NOT NULL CHECK(status IN ('active','paused','expired')),
 CHECK(expires_at=started_at+86400000)
);
--> statement-breakpoint
CREATE INDEX institution_scheduler_trials_owner ON institution_scheduler_trials(uid,expires_at);
--> statement-breakpoint
CREATE TABLE institution_scheduler_quanta (
 id TEXT PRIMARY KEY NOT NULL,
 trial_id TEXT NOT NULL REFERENCES institution_scheduler_trials(id),
 uid TEXT NOT NULL,
 slot INTEGER NOT NULL,
 sequence INTEGER NOT NULL CHECK(sequence BETWEEN 0 AND 7),
 delivery_key TEXT NOT NULL,
 started_at INTEGER NOT NULL,
 finished_at INTEGER,
 lease_until INTEGER NOT NULL,
 token TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('running','completed','skipped','failed','interrupted')),
 reason TEXT,
 before_json TEXT,
 after_json TEXT
);
--> statement-breakpoint
CREATE UNIQUE INDEX institution_scheduler_quantum_slot ON institution_scheduler_quanta(trial_id,slot,sequence);
--> statement-breakpoint
CREATE UNIQUE INDEX institution_scheduler_quantum_delivery ON institution_scheduler_quanta(trial_id,delivery_key);
--> statement-breakpoint
CREATE INDEX institution_scheduler_quantum_owner ON institution_scheduler_quanta(uid,status,lease_until);
