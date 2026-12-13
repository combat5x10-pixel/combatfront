CREATE TABLE background_work_slots (
  kind TEXT NOT NULL,
  uid TEXT NOT NULL,
  queued_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  lease_until INTEGER NOT NULL DEFAULT 0,
  token TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (kind, uid)
);
--> statement-breakpoint
CREATE INDEX background_work_slots_active ON background_work_slots(kind, lease_until);
--> statement-breakpoint
CREATE INDEX background_work_slots_waiting ON background_work_slots(kind, queued_at, uid);
