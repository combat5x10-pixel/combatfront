CREATE TABLE multiplayer_admission_sessions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  session_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  queued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  admitted_until INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE UNIQUE INDEX multiplayer_admission_sessions_session_id_unique ON multiplayer_admission_sessions(session_id);
--> statement-breakpoint
CREATE INDEX multiplayer_admission_active ON multiplayer_admission_sessions(admitted_until);
--> statement-breakpoint
CREATE INDEX multiplayer_admission_owner ON multiplayer_admission_sessions(uid, expires_at);
