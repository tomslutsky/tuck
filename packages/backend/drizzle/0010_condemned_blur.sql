CREATE TABLE `visit_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`captured_at` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`snapshot_json` text NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_visit_snapshots_household` ON `visit_snapshots` (`household_id`);