CREATE TABLE `cashflow_earmarks` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`name` text NOT NULL,
	`target_amount_minor` integer,
	`target_date` text,
	`monthly_contribution_minor` integer DEFAULT 0 NOT NULL,
	`initial_balance_minor` integer DEFAULT 0 NOT NULL,
	`start_month` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`month_overrides_json` text DEFAULT '{}' NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_cf_earmarks_household_status` ON `cashflow_earmarks` (`household_id`,`status`);--> statement-breakpoint
CREATE TABLE `cashflow_settings` (
	`household_id` text PRIMARY KEY NOT NULL,
	`emergency_floor_minor` integer DEFAULT 0 NOT NULL,
	`expected_salary_day` integer DEFAULT 10 NOT NULL,
	`expected_monthly_income_minor` integer,
	`variable_budget_minor` integer,
	`planned_savings_minor` integer,
	`category_targets_json` text DEFAULT '{}' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `normalized_transactions` ADD `household_one_off` integer;--> statement-breakpoint
ALTER TABLE `normalized_transactions` ADD `household_earmark_id` text;