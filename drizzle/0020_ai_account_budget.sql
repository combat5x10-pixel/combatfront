CREATE TABLE `ai_account_daily_budget` (
	`uid` text NOT NULL,
	`day` integer NOT NULL,
	`reserved` integer DEFAULT 0 NOT NULL,
	`spent` integer DEFAULT 0 NOT NULL,
	`requests` integer DEFAULT 0 NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`uid`, `day`)
);
--> statement-breakpoint
CREATE TABLE `ai_budget_reservations` (
	`id` text PRIMARY KEY NOT NULL,
	`uid` text NOT NULL,
	`day` integer NOT NULL,
	`amount` integer NOT NULL,
	`status` text NOT NULL,
	`spent` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ai_budget_reservations_account_day` ON `ai_budget_reservations` (`uid`,`day`);