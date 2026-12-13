CREATE TABLE `service_investigation_sync` (
	`uid` text PRIMARY KEY NOT NULL,
	`cursor_at` integer,
	`cursor_id` text,
	`cursor_mode` text,
	`complete` integer DEFAULT 0 NOT NULL
);
