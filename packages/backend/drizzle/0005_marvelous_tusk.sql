CREATE TABLE `assistant_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`thread_id` text NOT NULL,
	`role` text NOT NULL,
	`status` text DEFAULT 'done' NOT NULL,
	`text` text DEFAULT '' NOT NULL,
	`parts_json` text DEFAULT '{"version":1,"parts":[]}' NOT NULL,
	`error` text,
	`duration_ms` integer,
	`view_context_json` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `assistant_threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_assistant_messages_thread_created` ON `assistant_messages` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `assistant_threads` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`title` text NOT NULL,
	`provider` text DEFAULT 'codex' NOT NULL,
	`provider_session_id` text,
	`model` text,
	`effort` text,
	`pinned` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_assistant_threads_household_updated` ON `assistant_threads` (`household_id`,`updated_at`);