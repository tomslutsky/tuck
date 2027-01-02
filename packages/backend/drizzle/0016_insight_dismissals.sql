CREATE TABLE `insight_dismissals` (
	`household_id` text NOT NULL,
	`insight_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`dismissed_at` integer NOT NULL,
	PRIMARY KEY(`household_id`, `insight_key`),
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
