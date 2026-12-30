CREATE TABLE `tax_earners` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`label` text DEFAULT 'מפרנס ראשי' NOT NULL,
	`is_primary` integer DEFAULT false NOT NULL,
	`annual_gross_salary_minor` integer DEFAULT 0 NOT NULL,
	`tax_credit_points` real DEFAULT 2.25 NOT NULL,
	`credit_profile_json` text,
	`pension_employee_pct` real DEFAULT 6 NOT NULL,
	`pension_employer_pct` real DEFAULT 6.5 NOT NULL,
	`hishtalmut_employee_pct` real DEFAULT 2.5 NOT NULL,
	`hishtalmut_employer_pct` real DEFAULT 7.5 NOT NULL,
	`ytd_gross_minor` integer,
	`last_payslip_month` text,
	`tax_year` integer DEFAULT 2026 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_tax_earners_household` ON `tax_earners` (`household_id`);
--> statement-breakpoint
INSERT INTO `tax_earners` (
	`id`,
	`household_id`,
	`label`,
	`is_primary`,
	`annual_gross_salary_minor`,
	`tax_credit_points`,
	`tax_year`,
	`created_at`,
	`updated_at`
)
SELECT
	'primary-' || `household_id`,
	`household_id`,
	'מפרנס ראשי',
	1,
	`annual_gross_salary_minor`,
	COALESCE(`tax_credit_points`, 2.25),
	COALESCE(`tax_year`, 2026),
	`updated_at`,
	`updated_at`
FROM `planning_profile`
WHERE `annual_gross_salary_minor` IS NOT NULL AND `annual_gross_salary_minor` > 0;
