CREATE TABLE `install_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`device_name` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`consent_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`redeemed_at` integer,
	`redeemed_device_id` text,
	FOREIGN KEY (`redeemed_device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_install_invites_code_hash` ON `install_invites` (`code_hash`);
--> statement-breakpoint
CREATE INDEX `idx_install_invites_owner_created` ON `install_invites` (`owner_user_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_install_invites_status_expiry` ON `install_invites` (`status`,`expires_at`);
--> statement-breakpoint
PRAGMA optimize;
