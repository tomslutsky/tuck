CREATE TABLE `recurring_overrides` (
	`household_id` text NOT NULL,
	`merchant_key` text NOT NULL,
	`kind_override` text,
	`dismissed` integer DEFAULT false NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`household_id`, `merchant_key`),
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
