CREATE TABLE workshop_project_revisions (
  uid TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
  request_id TEXT NOT NULL, name TEXT NOT NULL, updated_at INTEGER NOT NULL,
  sha256 TEXT NOT NULL, object_key TEXT NOT NULL,
  PRIMARY KEY (uid,id,revision)
);
--> statement-breakpoint
CREATE UNIQUE INDEX workshop_project_request ON workshop_project_revisions(uid,id,request_id);
