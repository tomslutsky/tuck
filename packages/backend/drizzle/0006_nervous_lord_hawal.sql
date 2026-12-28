CREATE TABLE `planning_profile` (
	`household_id` text PRIMARY KEY NOT NULL,
	`marginal_tax_rate_pct` real DEFAULT 47 NOT NULL,
	`include_surtax` integer DEFAULT false NOT NULL,
	`capital_gains_tax_rate_pct` real DEFAULT 25 NOT NULL,
	`gemel_effective_tax_rate_pct` real DEFAULT 10 NOT NULL,
	`current_monthly_rent_minor` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `equity_grants` ADD `grant_price_minor` integer;--> statement-breakpoint
ALTER TABLE `equity_grants` ADD `grant_price_currency` text;