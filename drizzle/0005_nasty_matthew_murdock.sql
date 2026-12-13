CREATE TABLE `messenger_messages` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uid` text NOT NULL,
	`session` text NOT NULL,
	`id` text NOT NULL,
	`payload` text NOT NULL,
	`search` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `messenger_message_owner_id` ON `messenger_messages` (`uid`,`id`);--> statement-breakpoint
CREATE INDEX `messenger_message_session_seq` ON `messenger_messages` (`uid`,`session`,`seq`);--> statement-breakpoint
CREATE TABLE `messenger_sessions` (
	`uid` text NOT NULL,
	`id` text NOT NULL,
	`thread` text NOT NULL,
	`title` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`uid`, `id`)
);
--> statement-breakpoint
CREATE INDEX `messenger_sessions_owner_thread_time` ON `messenger_sessions` (`uid`,`thread`,`updated_at`,`id`);