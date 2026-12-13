CREATE TABLE `championship_watch` (
	`uid` text NOT NULL,
	`id` text NOT NULL,
	`finished_at` integer NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`state` text NOT NULL,
	`retry_at` integer DEFAULT 0 NOT NULL,
	`source` text NOT NULL,
	`progress` text NOT NULL,
	PRIMARY KEY(`uid`, `id`)
);
--> statement-breakpoint
CREATE INDEX `championship_watch_pending` ON `championship_watch` (`uid`,`state`,`retry_at`,`finished_at`);