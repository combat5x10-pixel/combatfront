CREATE TABLE `tactical_candidates` (
	`uid` text NOT NULL,
	`id` text NOT NULL,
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
CREATE INDEX `tactical_candidates_owner_status_time` ON `tactical_candidates` (`uid`,`status`,`updated_at`);