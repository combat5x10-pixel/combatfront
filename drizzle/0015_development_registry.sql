CREATE TABLE `development_attempts` (
	`uid` text NOT NULL,
	`task_id` text NOT NULL,
	`id` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`uid`, `id`)
);
--> statement-breakpoint
CREATE INDEX `development_attempts_owner_task` ON `development_attempts` (`uid`,`task_id`);--> statement-breakpoint
CREATE TABLE `development_tasks` (
	`uid` text NOT NULL,
	`id` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`status` text NOT NULL,
	`commander` text NOT NULL,
	`source_institution` text NOT NULL,
	`updated_at` integer NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`uid`, `id`)
);
--> statement-breakpoint
CREATE INDEX `development_tasks_owner_status_time` ON `development_tasks` (`uid`,`status`,`updated_at`);--> statement-breakpoint
CREATE TABLE `institutional_events` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uid` text NOT NULL,
	`id` text NOT NULL,
	`task_id` text NOT NULL,
	`event_type` text NOT NULL,
	`at` integer NOT NULL,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `institutional_events_owner_id` ON `institutional_events` (`uid`,`id`);--> statement-breakpoint
CREATE INDEX `institutional_events_owner_seq` ON `institutional_events` (`uid`,`seq`);