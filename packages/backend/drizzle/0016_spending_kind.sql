ALTER TABLE `normalized_transactions` ADD `household_spending_kind` text CHECK (`household_spending_kind` IN ('fixed', 'variable'));
