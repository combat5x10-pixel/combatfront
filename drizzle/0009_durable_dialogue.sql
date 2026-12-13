CREATE TABLE `messenger_turns` (
	`uid` text NOT NULL,
	`id` text NOT NULL,
	`session` text NOT NULL,
	`thread` text NOT NULL,
	`state` text NOT NULL,
	`draft` text DEFAULT '[]' NOT NULL,
	`result` text,
	`error` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`uid`, `id`)
);
--> statement-breakpoint
CREATE INDEX `messenger_turn_owner_thread_time` ON `messenger_turns` (`uid`,`thread`,`updated_at`);