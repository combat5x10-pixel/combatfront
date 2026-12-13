CREATE TABLE `review_grants` (
	`uid` text NOT NULL,
	`day` integer NOT NULL,
	`record_key` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`uid`, `day`, `record_key`)
);
