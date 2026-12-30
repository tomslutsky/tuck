CREATE TABLE `provider_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`provider` text NOT NULL,
	`label` text DEFAULT '' NOT NULL,
	`secret_key` text NOT NULL,
	`session_profile_key` text,
	`manual_login` integer DEFAULT false NOT NULL,
	`config_json` text,
	`enabled` integer DEFAULT true NOT NULL,
	`last_sync_at` integer,
	`last_sync_status` text,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_provider_connections_secret_key` ON `provider_connections` (`secret_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_provider_connections_session_profile_key` ON `provider_connections` (`session_profile_key`);--> statement-breakpoint
CREATE INDEX `idx_provider_connections_household_provider` ON `provider_connections` (`household_id`,`provider`);--> statement-breakpoint
CREATE TABLE `connection_accounts` (
	`connection_id` text NOT NULL,
	`account_id` text NOT NULL,
	`last_seen_at` integer NOT NULL,
	PRIMARY KEY(`connection_id`, `account_id`),
	FOREIGN KEY (`connection_id`) REFERENCES `provider_connections`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `normalized_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_connection_accounts_account` ON `connection_accounts` (`account_id`);--> statement-breakpoint
ALTER TABLE `raw_ingestion_batches` ADD `connection_id` text REFERENCES provider_connections(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX `idx_batches_household_connection_received` ON `raw_ingestion_batches` (`household_id`,`connection_id`,`received_at`);--> statement-breakpoint
INSERT OR IGNORE INTO `provider_connections` (
	`id`,
	`household_id`,
	`provider`,
	`label`,
	`secret_key`,
	`session_profile_key`,
	`manual_login`,
	`config_json`,
	`enabled`,
	`last_sync_at`,
	`last_sync_status`,
	`last_error`,
	`created_at`,
	`updated_at`
)
SELECT
	'legacy:' || `household_id` || ':' || `provider`,
	`household_id`,
	`provider`,
	'',
	'provider:' || `provider`,
	CASE WHEN `provider` = 'hapoalim' THEN 'hapoalim' ELSE NULL END,
	0,
	NULL,
	1,
	MAX(`received_at`),
	'ok',
	NULL,
	MIN(`received_at`),
	MAX(`received_at`)
FROM `raw_ingestion_batches`
WHERE `payload_kind` = 'bank'
	AND `transport` IN ('local-collector', 'local-cron')
GROUP BY `household_id`, `provider`;--> statement-breakpoint
UPDATE `raw_ingestion_batches`
SET `connection_id` = 'legacy:' || `household_id` || ':' || `provider`
WHERE `payload_kind` = 'bank'
	AND `transport` IN ('local-collector', 'local-cron')
	AND `connection_id` IS NULL;--> statement-breakpoint
INSERT OR IGNORE INTO `connection_accounts` (`connection_id`, `account_id`, `last_seen_at`)
SELECT `pc`.`id`, `na`.`id`, `na`.`last_successful_sync_at`
FROM `provider_connections` `pc`
INNER JOIN `normalized_accounts` `na`
	ON `na`.`household_id` = `pc`.`household_id`
	AND `na`.`provider` = `pc`.`provider`
WHERE `pc`.`provider` != 'ibkr';--> statement-breakpoint
INSERT OR IGNORE INTO `provider_connections` (
	`id`,
	`household_id`,
	`provider`,
	`label`,
	`secret_key`,
	`session_profile_key`,
	`manual_login`,
	`config_json`,
	`enabled`,
	`last_sync_at`,
	`last_sync_status`,
	`last_error`,
	`created_at`,
	`updated_at`
)
SELECT
	`id`,
	`household_id`,
	'ibkr',
	`label`,
	`secret_key`,
	NULL,
	0,
	json_object('flexQueryId', `flex_query_id`),
	`enabled`,
	`last_sync_at`,
	`last_sync_status`,
	`last_error`,
	`created_at`,
	`updated_at`
FROM `ibkr_connections`;--> statement-breakpoint
UPDATE `raw_ingestion_batches`
SET `connection_id` = (
	SELECT `pc`.`id`
	FROM `provider_connections` `pc`
	WHERE `pc`.`household_id` = `raw_ingestion_batches`.`household_id`
		AND `pc`.`provider` = 'ibkr'
	ORDER BY `pc`.`created_at` ASC
	LIMIT 1
)
WHERE `payload_kind` = 'brokerage'
	AND `provider` = 'ibkr'
	AND `connection_id` IS NULL;--> statement-breakpoint
DROP TABLE `ibkr_connections`;
