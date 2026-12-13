CREATE TABLE `tactical_observations` (
	`uid` text NOT NULL,
	`id` text NOT NULL,
	`candidate_id` text NOT NULL,
	`report_id` text NOT NULL,
	`commander` text NOT NULL,
	`mode` text NOT NULL,
	`created_at` integer NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`uid`, `id`)
);
--> statement-breakpoint
CREATE INDEX `tactical_observations_owner_candidate` ON `tactical_observations` (`uid`,`candidate_id`);--> statement-breakpoint
CREATE TABLE `tactical_rechecks` (
	`uid` text NOT NULL,
	`id` text NOT NULL,
	`candidate_id` text NOT NULL,
	`commander` text NOT NULL,
	`mode` text NOT NULL,
	`map_id` text NOT NULL,
	`status` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`lease_token` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`uid`, `id`)
);
--> statement-breakpoint
CREATE INDEX `tactical_rechecks_owner_status_time` ON `tactical_rechecks` (`uid`,`status`,`updated_at`);