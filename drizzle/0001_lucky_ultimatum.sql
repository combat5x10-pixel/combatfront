CREATE TABLE `brigade_commands` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`room` text NOT NULL,
	`uid` text NOT NULL,
	`side` text NOT NULL,
	`sector` integer NOT NULL,
	`payload` text NOT NULL,
	`request_id` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `brigade_request_unique` ON `brigade_commands` (`room`,`uid`,`request_id`);--> statement-breakpoint
CREATE INDEX `brigade_commands_room_id` ON `brigade_commands` (`room`,`id`);--> statement-breakpoint
CREATE TABLE `brigade_members` (
	`room` text NOT NULL,
	`uid` text NOT NULL,
	`side` text NOT NULL,
	`sector` integer NOT NULL,
	`nickname` text NOT NULL,
	`seen` integer NOT NULL,
	PRIMARY KEY(`room`, `uid`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `brigade_seat_unique` ON `brigade_members` (`room`,`side`,`sector`);--> statement-breakpoint
CREATE TABLE `brigade_rooms` (
	`code` text PRIMARY KEY NOT NULL,
	`host_uid` text NOT NULL,
	`config` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`snapshot` text,
	`version` integer DEFAULT 0 NOT NULL,
	`ack` integer DEFAULT 0 NOT NULL
);
