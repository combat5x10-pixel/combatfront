CREATE TABLE `brigade_advisor_usage` (
	`uid` text NOT NULL,
	`day` integer NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`last_at` integer NOT NULL,
	PRIMARY KEY(`uid`, `day`)
);
--> statement-breakpoint
CREATE TABLE `brigade_reports` (
	`uid` text NOT NULL,
	`id` text NOT NULL,
	`payload` text NOT NULL,
	`notes` text DEFAULT '[]' NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`uid`, `id`)
);
--> statement-breakpoint
CREATE INDEX `brigade_reports_owner_time` ON `brigade_reports` (`uid`,`updated_at`);
--> statement-breakpoint
UPDATE brigade_briefings SET payload = json_set(payload, '$.chats', json('{}'));
