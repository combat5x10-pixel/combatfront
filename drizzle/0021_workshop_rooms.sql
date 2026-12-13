CREATE TABLE `workshop_room_moves` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`seq` integer NOT NULL,
	`move` text NOT NULL,
	FOREIGN KEY (`code`) REFERENCES `workshop_rooms`(`code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workshop_room_moves_seq` ON `workshop_room_moves` (`code`,`seq`);--> statement-breakpoint
CREATE TABLE `workshop_rooms` (
	`code` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`request_id` text NOT NULL,
	`guest` text,
	`created` integer NOT NULL,
	`status` text NOT NULL,
	`host_name` text NOT NULL,
	`guest_name` text,
	`host_seen` integer NOT NULL,
	`guest_seen` integer DEFAULT 0 NOT NULL,
	`map_name` text NOT NULL,
	`config` text NOT NULL,
	`recipe` text,
	`art_path` text,
	`checkpoint` text,
	`checkpoint_tick` integer DEFAULT -1 NOT NULL,
	`result` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workshop_rooms_request` ON `workshop_rooms` (`owner`,`request_id`);--> statement-breakpoint
CREATE INDEX `workshop_rooms_waiting` ON `workshop_rooms` (`status`,`host_seen`);