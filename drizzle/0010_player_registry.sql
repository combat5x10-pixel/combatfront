CREATE TABLE `player_registry` (
	`uid` text PRIMARY KEY NOT NULL,
	`display_name` text DEFAULT '' NOT NULL,
	`updated_at` integer NOT NULL,
	`online_synced_at` integer,
	`training_synced_at` integer
);
--> statement-breakpoint
CREATE TABLE `player_registry_battles` (
	`uid` text NOT NULL,
	`mode` text NOT NULL,
	`id` text NOT NULL,
	`outcome` text NOT NULL,
	`finished_at` integer NOT NULL,
	`own_losses` integer,
	`enemy_losses` integer,
	`artillery_measured` integer DEFAULT 0 NOT NULL,
	`artillery_shots` integer,
	`artillery_casualties` integer,
	`enemy_guns_neutralized` integer,
	`source_priority` integer NOT NULL,
	PRIMARY KEY(`uid`, `mode`, `id`)
);
--> statement-breakpoint
CREATE INDEX `player_registry_mode_owner` ON `player_registry_battles` (`mode`,`uid`);--> statement-breakpoint
CREATE TABLE `player_registry_imports` (
	`source` text PRIMARY KEY NOT NULL,
	`cursor` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `player_registry_legacy` (
	`uid` text PRIMARY KEY NOT NULL,
	`battles` integer NOT NULL,
	`victories` integer NOT NULL,
	`defeats` integer NOT NULL,
	`draws` integer NOT NULL,
	`own_losses` integer NOT NULL,
	`enemy_losses` integer NOT NULL
);
