CREATE TABLE `commander_experience` (
	`uid` text NOT NULL,
	`mode` text NOT NULL,
	`id` text NOT NULL,
	`payload` text NOT NULL,
	`finished_at` integer NOT NULL,
	PRIMARY KEY(`uid`, `mode`, `id`)
);
--> statement-breakpoint
CREATE INDEX `commander_experience_owner_mode_time` ON `commander_experience` (`uid`,`mode`,`finished_at`);