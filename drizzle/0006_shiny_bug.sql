CREATE TABLE `enemy_battle_reports` (
	`uid` text NOT NULL,
	`id` text NOT NULL,
	`payload` text NOT NULL,
	`finished_at` integer NOT NULL,
	PRIMARY KEY(`uid`, `id`)
);
--> statement-breakpoint
CREATE INDEX `enemy_battle_reports_owner_time` ON `enemy_battle_reports` (`uid`,`finished_at`);