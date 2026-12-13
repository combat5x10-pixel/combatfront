CREATE TABLE `service_investigations` (
	`uid` text NOT NULL,
	`id` text NOT NULL,
	`battle_id` text NOT NULL,
	`mode` text NOT NULL,
	`payload` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`uid`, `id`)
);
--> statement-breakpoint
CREATE INDEX `service_investigations_owner_time` ON `service_investigations` (`uid`,`updated_at`);