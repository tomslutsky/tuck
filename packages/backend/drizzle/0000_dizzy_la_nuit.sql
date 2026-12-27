CREATE TABLE `category_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`match_key` text NOT NULL,
	`sample_description` text NOT NULL,
	`category` text NOT NULL,
	`excluded` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_rules_household_match_key` ON `category_rules` (`household_id`,`match_key`);--> statement-breakpoint
CREATE TABLE `equity_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`provider` text NOT NULL,
	`grant_id` text NOT NULL,
	`employer_symbol` text NOT NULL,
	`grant_type` text NOT NULL,
	`grant_date` text,
	`total_shares` real NOT NULL,
	`vested_shares` real NOT NULL,
	`unvested_shares` real NOT NULL,
	`sold_shares` real NOT NULL,
	`section102_lockup_date` text,
	`trustee_name` text,
	`notes` text,
	`last_batch_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_grants_household_grant_id` ON `equity_grants` (`household_id`,`grant_id`);--> statement-breakpoint
CREATE INDEX `idx_grants_household` ON `equity_grants` (`household_id`);--> statement-breakpoint
CREATE TABLE `equity_vesting_tranches` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`grant_row_id` text NOT NULL,
	`grant_id` text NOT NULL,
	`vest_date` text NOT NULL,
	`shares` real NOT NULL,
	`status` text NOT NULL,
	`fmv_at_vest_minor` integer,
	`currency` text,
	`tax_withheld_shares` real,
	`tax_withheld_amount_minor` integer,
	`net_shares_delivered` real,
	`section102_release_date` text,
	`last_batch_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`grant_row_id`) REFERENCES `equity_grants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_tranches_household_grant_vest` ON `equity_vesting_tranches` (`household_id`,`grant_id`,`vest_date`);--> statement-breakpoint
CREATE INDEX `idx_tranches_household` ON `equity_vesting_tranches` (`household_id`);--> statement-breakpoint
CREATE INDEX `idx_tranches_grant_row` ON `equity_vesting_tranches` (`grant_row_id`);--> statement-breakpoint
CREATE TABLE `fx_rate_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text,
	`provider` text NOT NULL,
	`from_currency` text NOT NULL,
	`to_currency` text NOT NULL,
	`rate` real NOT NULL,
	`report_date` text NOT NULL,
	`last_batch_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_fx_household_pair_date` ON `fx_rate_snapshots` (`household_id`,`from_currency`,`to_currency`,`report_date`);--> statement-breakpoint
CREATE TABLE `households` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ibkr_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`label` text NOT NULL,
	`flex_query_id` text NOT NULL,
	`secret_key` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`last_sync_at` integer,
	`last_sync_status` text,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_ibkr_household` ON `ibkr_connections` (`household_id`);--> statement-breakpoint
CREATE INDEX `idx_ibkr_enabled` ON `ibkr_connections` (`enabled`);--> statement-breakpoint
CREATE TABLE `normalized_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`provider` text NOT NULL,
	`account_number` text NOT NULL,
	`currency` text,
	`balance_minor` integer,
	`balance_date` text,
	`card_frame_minor` integer,
	`card_type` text,
	`savings_account` integer,
	`earliest_covered_date` text,
	`latest_covered_date` text,
	`last_successful_sync_at` integer NOT NULL,
	`last_batch_id` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_accounts_household_provider_number` ON `normalized_accounts` (`household_id`,`provider`,`account_number`);--> statement-breakpoint
CREATE INDEX `idx_accounts_household` ON `normalized_accounts` (`household_id`);--> statement-breakpoint
CREATE TABLE `normalized_brokerage_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`provider` text NOT NULL,
	`account_number` text NOT NULL,
	`base_currency` text NOT NULL,
	`nav_in_base_minor` integer,
	`nav_date` text,
	`earliest_covered_date` text,
	`latest_covered_date` text,
	`last_successful_sync_at` integer NOT NULL,
	`last_batch_id` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_brokerage_accts_household_provider_num` ON `normalized_brokerage_accounts` (`household_id`,`provider`,`account_number`);--> statement-breakpoint
CREATE INDEX `idx_brokerage_accts_household` ON `normalized_brokerage_accounts` (`household_id`);--> statement-breakpoint
CREATE TABLE `normalized_brokerage_activities` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`provider` text NOT NULL,
	`account_number` text NOT NULL,
	`dedup_key` text NOT NULL,
	`external_id` text,
	`activity_type` text NOT NULL,
	`date` text NOT NULL,
	`settlement_date` text,
	`symbol` text,
	`quantity` real,
	`price` real,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`fee_minor` integer,
	`fx_rate_to_base` real,
	`description` text NOT NULL,
	`first_seen_batch_id` text NOT NULL,
	`last_seen_batch_id` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`first_seen_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_seen_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_brok_act_household_provider_acct_dedup` ON `normalized_brokerage_activities` (`household_id`,`provider`,`account_number`,`dedup_key`);--> statement-breakpoint
CREATE INDEX `idx_brok_act_household_date` ON `normalized_brokerage_activities` (`household_id`,`date`);--> statement-breakpoint
CREATE TABLE `normalized_cash_balances` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`provider` text NOT NULL,
	`account_number` text NOT NULL,
	`currency` text NOT NULL,
	`ending_cash_minor` integer NOT NULL,
	`settled_cash_minor` integer,
	`accrued_dividends_minor` integer,
	`as_of_date` text NOT NULL,
	`last_batch_id` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_cash_household_provider_acct_ccy` ON `normalized_cash_balances` (`household_id`,`provider`,`account_number`,`currency`);--> statement-breakpoint
CREATE INDEX `idx_cash_household` ON `normalized_cash_balances` (`household_id`);--> statement-breakpoint
CREATE TABLE `normalized_positions` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`provider` text NOT NULL,
	`account_number` text NOT NULL,
	`symbol` text NOT NULL,
	`isin` text,
	`asset_category` text,
	`description` text,
	`currency` text NOT NULL,
	`quantity` real NOT NULL,
	`multiplier` real,
	`mark_price` real,
	`market_value_minor` integer NOT NULL,
	`cost_basis_minor` integer,
	`unrealized_pnl_minor` integer,
	`as_of_date` text NOT NULL,
	`restriction_status` text DEFAULT 'sellable' NOT NULL,
	`last_batch_id` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_pos_household_provider_acct_symbol` ON `normalized_positions` (`household_id`,`provider`,`account_number`,`symbol`);--> statement-breakpoint
CREATE INDEX `idx_pos_household` ON `normalized_positions` (`household_id`);--> statement-breakpoint
CREATE TABLE `normalized_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`provider` text NOT NULL,
	`account_number` text NOT NULL,
	`dedup_key` text NOT NULL,
	`external_id` text,
	`type` text NOT NULL,
	`date` text NOT NULL,
	`processed_date` text NOT NULL,
	`original_amount_minor` integer NOT NULL,
	`original_currency` text NOT NULL,
	`charged_amount_minor` integer NOT NULL,
	`charged_currency` text,
	`description` text NOT NULL,
	`memo` text,
	`status` text NOT NULL,
	`installment_number` integer,
	`installment_total` integer,
	`provider_category` text,
	`merchant_key` text,
	`auto_category` text,
	`auto_category_source` text,
	`auto_excluded` integer,
	`first_seen_batch_id` text NOT NULL,
	`last_seen_batch_id` text NOT NULL,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`household_category` text,
	`household_notes` text,
	`household_excluded` integer,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`first_seen_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_seen_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_txns_household_provider_acct_dedup` ON `normalized_transactions` (`household_id`,`provider`,`account_number`,`dedup_key`);--> statement-breakpoint
CREATE INDEX `idx_txns_household_date_id` ON `normalized_transactions` (`household_id`,`date`,`id`);--> statement-breakpoint
CREATE INDEX `idx_txns_household_provider_acct_date` ON `normalized_transactions` (`household_id`,`provider`,`account_number`,`date`);--> statement-breakpoint
CREATE INDEX `idx_txns_household_merchant_key` ON `normalized_transactions` (`household_id`,`merchant_key`);--> statement-breakpoint
CREATE INDEX `idx_txns_household_status` ON `normalized_transactions` (`household_id`,`status`);--> statement-breakpoint
CREATE TABLE `raw_ingestion_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`batch_id` text NOT NULL,
	`payload_hash` text NOT NULL,
	`payload_kind` text DEFAULT 'bank' NOT NULL,
	`transport` text DEFAULT 'local-collector' NOT NULL,
	`raw_blob_path` text,
	`raw_accounts_json` text,
	`received_at` integer NOT NULL,
	`provider` text NOT NULL,
	`source_json` text NOT NULL,
	`coverage_start_date` text NOT NULL,
	`coverage_scraped_at` text NOT NULL,
	`coverage_json` text NOT NULL,
	`account_count` integer NOT NULL,
	`transaction_count` integer NOT NULL,
	`future_debits_json` text,
	`reconciliation_status` text DEFAULT 'pending' NOT NULL,
	`reconciled_at` integer,
	`reconciler_version` integer,
	`reconciliation_stats_json` text,
	`reconciliation_error` text,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_batches_batch_id` ON `raw_ingestion_batches` (`batch_id`);--> statement-breakpoint
CREATE INDEX `idx_batches_household_provider_received` ON `raw_ingestion_batches` (`household_id`,`provider`,`received_at`);--> statement-breakpoint
CREATE INDEX `idx_batches_household_received` ON `raw_ingestion_batches` (`household_id`,`received_at`);