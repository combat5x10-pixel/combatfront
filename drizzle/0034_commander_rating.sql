-- Elo league ratings (academy rules 12). Archived versions and ladder anchors
-- are frozen; the player's rating comes from real battles only and never feeds
-- behavior admission. Ratings are per rules version and remain readable.
CREATE TABLE IF NOT EXISTS commander_rating (
 uid TEXT NOT NULL,
 commander TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>=0),
 rules_version TEXT NOT NULL,
 rating REAL NOT NULL DEFAULT 1500,
 played INTEGER NOT NULL DEFAULT 0 CHECK(played>=0),
 frozen INTEGER NOT NULL DEFAULT 0 CHECK(frozen IN (0,1)),
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(uid,commander,version,rules_version)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS commander_rating_board ON commander_rating(uid,rules_version,rating);
