CREATE TABLE `pension_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`account_key` text NOT NULL,
	`provider_code` text NOT NULL,
	`provider_name` text NOT NULL,
	`product_type` text NOT NULL,
	`wealth_bucket` text NOT NULL,
	`policy_number` text NOT NULL,
	`plan_name` text NOT NULL,
	`status` text NOT NULL,
	`as_of_date` text NOT NULL,
	`join_date` text,
	`liquidity_date` text,
	`balance_minor` integer NOT NULL,
	`currency` text DEFAULT 'ILS' NOT NULL,
	`fee_deposit_pct` real,
	`fee_accumulation_pct` real,
	`ytd_return_pct` real,
	`expected_monthly_pension_minor` integer,
	`expected_retirement_balance_minor` integer,
	`tracks_json` text DEFAULT '[]' NOT NULL,
	`last_batch_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_pension_household_key` ON `pension_accounts` (`household_id`,`account_key`);--> statement-breakpoint
CREATE INDEX `idx_pension_household_bucket` ON `pension_accounts` (`household_id`,`wealth_bucket`);