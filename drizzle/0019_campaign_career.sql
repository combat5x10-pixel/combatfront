CREATE TABLE `campaign_career_entries` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uid` text NOT NULL,
	`chapter` text NOT NULL,
	`generation` text NOT NULL,
	`item` text NOT NULL,
	`evidence` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_career_identity` ON `campaign_career_entries` (`uid`,`chapter`,`generation`,`item`);--> statement-breakpoint
CREATE INDEX `campaign_career_latest_reset` ON `campaign_career_entries` (`uid`,`chapter`,`item`,`seq`);