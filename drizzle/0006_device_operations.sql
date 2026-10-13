ALTER TABLE `devices` ADD COLUMN `inventory_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `health_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `last_inventory_at` integer;
--> statement-breakpoint
CREATE TABLE `file_transfers` (
  `id` text PRIMARY KEY NOT NULL,
  `device_id` text NOT NULL,
  `actor_user_id` text NOT NULL,
  `direction` text NOT NULL,
  `filename` text NOT NULL,
  `remote_path` text,
  `object_key` text,
  `size_bytes` integer DEFAULT 0 NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `error_message` text,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  `expires_at` integer NOT NULL,
  FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_file_transfers_device_created` ON `file_transfers` (`device_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_file_transfers_expiry` ON `file_transfers` (`expires_at`);
--> statement-breakpoint
PRAGMA optimize;
