CREATE TABLE `brigade_sides` (
	`room` text NOT NULL,
	`uid` text NOT NULL,
	`side` text NOT NULL,
	PRIMARY KEY(`room`, `uid`)
);
