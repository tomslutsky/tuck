CREATE TABLE `proposal_executions` (
	`household_id` text NOT NULL,
	`proposal_id` text NOT NULL,
	`status` text NOT NULL,
	`applied_at` integer NOT NULL,
	`undone_at` integer,
	`undo_snapshot_json` text,
	PRIMARY KEY(`household_id`, `proposal_id`),
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_normalized_accounts` (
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
	`last_batch_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_normalized_accounts`("id", "household_id", "provider", "account_number", "currency", "balance_minor", "balance_date", "card_frame_minor", "card_type", "savings_account", "earliest_covered_date", "latest_covered_date", "last_successful_sync_at", "last_batch_id", "updated_at") SELECT "id", "household_id", "provider", "account_number", "currency", "balance_minor", "balance_date", "card_frame_minor", "card_type", "savings_account", "earliest_covered_date", "latest_covered_date", "last_successful_sync_at", "last_batch_id", "updated_at" FROM `normalized_accounts`;--> statement-breakpoint
DROP TABLE `normalized_accounts`;--> statement-breakpoint
ALTER TABLE `__new_normalized_accounts` RENAME TO `normalized_accounts`;--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_accounts_household_provider_number` ON `normalized_accounts` (`household_id`,`provider`,`account_number`);--> statement-breakpoint
CREATE INDEX `idx_accounts_household` ON `normalized_accounts` (`household_id`);--> statement-breakpoint
CREATE TABLE `__new_normalized_brokerage_accounts` (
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
	`last_batch_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_normalized_brokerage_accounts`("id", "household_id", "provider", "account_number", "base_currency", "nav_in_base_minor", "nav_date", "earliest_covered_date", "latest_covered_date", "last_successful_sync_at", "last_batch_id", "updated_at") SELECT "id", "household_id", "provider", "account_number", "base_currency", "nav_in_base_minor", "nav_date", "earliest_covered_date", "latest_covered_date", "last_successful_sync_at", "last_batch_id", "updated_at" FROM `normalized_brokerage_accounts`;--> statement-breakpoint
DROP TABLE `normalized_brokerage_accounts`;--> statement-breakpoint
ALTER TABLE `__new_normalized_brokerage_accounts` RENAME TO `normalized_brokerage_accounts`;--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_brokerage_accts_household_provider_num` ON `normalized_brokerage_accounts` (`household_id`,`provider`,`account_number`);--> statement-breakpoint
CREATE INDEX `idx_brokerage_accts_household` ON `normalized_brokerage_accounts` (`household_id`);--> statement-breakpoint
CREATE TABLE `__new_normalized_brokerage_activities` (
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
	`first_seen_batch_id` text,
	`last_seen_batch_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`first_seen_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`last_seen_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_normalized_brokerage_activities`("id", "household_id", "provider", "account_number", "dedup_key", "external_id", "activity_type", "date", "settlement_date", "symbol", "quantity", "price", "amount_minor", "currency", "fee_minor", "fx_rate_to_base", "description", "first_seen_batch_id", "last_seen_batch_id", "updated_at") SELECT "id", "household_id", "provider", "account_number", "dedup_key", "external_id", "activity_type", "date", "settlement_date", "symbol", "quantity", "price", "amount_minor", "currency", "fee_minor", "fx_rate_to_base", "description", "first_seen_batch_id", "last_seen_batch_id", "updated_at" FROM `normalized_brokerage_activities`;--> statement-breakpoint
DROP TABLE `normalized_brokerage_activities`;--> statement-breakpoint
ALTER TABLE `__new_normalized_brokerage_activities` RENAME TO `normalized_brokerage_activities`;--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_brok_act_household_provider_acct_dedup` ON `normalized_brokerage_activities` (`household_id`,`provider`,`account_number`,`dedup_key`);--> statement-breakpoint
CREATE INDEX `idx_brok_act_household_date` ON `normalized_brokerage_activities` (`household_id`,`date`);--> statement-breakpoint
CREATE TABLE `__new_normalized_cash_balances` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`provider` text NOT NULL,
	`account_number` text NOT NULL,
	`currency` text NOT NULL,
	`ending_cash_minor` integer NOT NULL,
	`settled_cash_minor` integer,
	`accrued_dividends_minor` integer,
	`as_of_date` text NOT NULL,
	`last_batch_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_normalized_cash_balances`("id", "household_id", "provider", "account_number", "currency", "ending_cash_minor", "settled_cash_minor", "accrued_dividends_minor", "as_of_date", "last_batch_id", "updated_at") SELECT "id", "household_id", "provider", "account_number", "currency", "ending_cash_minor", "settled_cash_minor", "accrued_dividends_minor", "as_of_date", "last_batch_id", "updated_at" FROM `normalized_cash_balances`;--> statement-breakpoint
DROP TABLE `normalized_cash_balances`;--> statement-breakpoint
ALTER TABLE `__new_normalized_cash_balances` RENAME TO `normalized_cash_balances`;--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_cash_household_provider_acct_ccy` ON `normalized_cash_balances` (`household_id`,`provider`,`account_number`,`currency`);--> statement-breakpoint
CREATE INDEX `idx_cash_household` ON `normalized_cash_balances` (`household_id`);--> statement-breakpoint
CREATE TABLE `__new_normalized_positions` (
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
	`last_batch_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_normalized_positions`("id", "household_id", "provider", "account_number", "symbol", "isin", "asset_category", "description", "currency", "quantity", "multiplier", "mark_price", "market_value_minor", "cost_basis_minor", "unrealized_pnl_minor", "as_of_date", "restriction_status", "last_batch_id", "updated_at") SELECT "id", "household_id", "provider", "account_number", "symbol", "isin", "asset_category", "description", "currency", "quantity", "multiplier", "mark_price", "market_value_minor", "cost_basis_minor", "unrealized_pnl_minor", "as_of_date", "restriction_status", "last_batch_id", "updated_at" FROM `normalized_positions`;--> statement-breakpoint
DROP TABLE `normalized_positions`;--> statement-breakpoint
ALTER TABLE `__new_normalized_positions` RENAME TO `normalized_positions`;--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_pos_household_provider_acct_symbol` ON `normalized_positions` (`household_id`,`provider`,`account_number`,`symbol`);--> statement-breakpoint
CREATE INDEX `idx_pos_household` ON `normalized_positions` (`household_id`);--> statement-breakpoint
CREATE TABLE `__new_normalized_transactions` (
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
	`first_seen_batch_id` text,
	`last_seen_batch_id` text,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`household_category` text,
	`household_notes` text,
	`household_excluded` integer,
	`household_one_off` integer,
	`household_earmark_id` text,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`first_seen_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`last_seen_batch_id`) REFERENCES `raw_ingestion_batches`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`household_earmark_id`) REFERENCES `cashflow_earmarks`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
UPDATE `normalized_transactions` SET `household_earmark_id` = NULL WHERE `household_earmark_id` IS NOT NULL AND `household_earmark_id` NOT IN (SELECT `id` FROM `cashflow_earmarks`);--> statement-breakpoint
INSERT INTO `__new_normalized_transactions`("id", "household_id", "provider", "account_number", "dedup_key", "external_id", "type", "date", "processed_date", "original_amount_minor", "original_currency", "charged_amount_minor", "charged_currency", "description", "memo", "status", "installment_number", "installment_total", "provider_category", "merchant_key", "auto_category", "auto_category_source", "auto_excluded", "first_seen_batch_id", "last_seen_batch_id", "first_seen_at", "last_seen_at", "updated_at", "household_category", "household_notes", "household_excluded", "household_one_off", "household_earmark_id") SELECT "id", "household_id", "provider", "account_number", "dedup_key", "external_id", "type", "date", "processed_date", "original_amount_minor", "original_currency", "charged_amount_minor", "charged_currency", "description", "memo", "status", "installment_number", "installment_total", "provider_category", "merchant_key", "auto_category", "auto_category_source", "auto_excluded", "first_seen_batch_id", "last_seen_batch_id", "first_seen_at", "last_seen_at", "updated_at", "household_category", "household_notes", "household_excluded", "household_one_off", "household_earmark_id" FROM `normalized_transactions`;--> statement-breakpoint
DROP TABLE `normalized_transactions`;--> statement-breakpoint
ALTER TABLE `__new_normalized_transactions` RENAME TO `normalized_transactions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_txns_household_provider_acct_dedup` ON `normalized_transactions` (`household_id`,`provider`,`account_number`,`dedup_key`);--> statement-breakpoint
CREATE INDEX `idx_txns_household_date_id` ON `normalized_transactions` (`household_id`,`date`,`id`);--> statement-breakpoint
CREATE INDEX `idx_txns_household_provider_acct_date` ON `normalized_transactions` (`household_id`,`provider`,`account_number`,`date`);--> statement-breakpoint
CREATE INDEX `idx_txns_household_merchant_key` ON `normalized_transactions` (`household_id`,`merchant_key`);--> statement-breakpoint
CREATE INDEX `idx_txns_household_status` ON `normalized_transactions` (`household_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_txns_household_earmark_id` ON `normalized_transactions` (`household_earmark_id`);