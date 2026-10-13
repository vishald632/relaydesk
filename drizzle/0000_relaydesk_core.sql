PRAGMA foreign_keys=ON;
--> statement-breakpoint
CREATE TABLE `devices` (
  `id` text PRIMARY KEY NOT NULL,
  `owner_user_id` text NOT NULL,
  `name` text NOT NULL,
  `secret_hash` text NOT NULL,
  `status` text DEFAULT 'offline' NOT NULL,
  `platform` text,
  `hostname` text,
  `agent_version` text,
  `monitors_json` text DEFAULT '[]' NOT NULL,
  `selected_monitor_id` text,
  `stream_quality` integer DEFAULT 72 NOT NULL,
  `stream_width` integer DEFAULT 1280 NOT NULL,
  `last_seen_at` integer,
  `last_frame_at` integer,
  `created_at` integer NOT NULL,
  `revoked_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_devices_secret_hash` ON `devices` (`secret_hash`);
--> statement-breakpoint
CREATE INDEX `idx_devices_owner_last_seen` ON `devices` (`owner_user_id`,`last_seen_at`);
--> statement-breakpoint
CREATE TABLE `commands` (
  `id` text PRIMARY KEY NOT NULL,
  `device_id` text NOT NULL,
  `actor_user_id` text NOT NULL,
  `type` text NOT NULL,
  `payload_json` text DEFAULT '{}' NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `created_at` integer NOT NULL,
  `delivered_at` integer,
  `completed_at` integer,
  `result_json` text,
  `attempts` integer DEFAULT 0 NOT NULL,
  FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_commands_device_status_created` ON `commands` (`device_id`,`status`,`created_at`);
--> statement-breakpoint
CREATE TABLE `support_sessions` (
  `id` text PRIMARY KEY NOT NULL,
  `code` text NOT NULL,
  `admin_user_id` text NOT NULL,
  `admin_token_hash` text NOT NULL,
  `customer_token_hash` text,
  `customer_name` text,
  `status` text DEFAULT 'waiting' NOT NULL,
  `consent_json` text DEFAULT '{}' NOT NULL,
  `created_at` integer NOT NULL,
  `expires_at` integer NOT NULL,
  `connected_at` integer,
  `ended_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_support_sessions_code` ON `support_sessions` (`code`);
--> statement-breakpoint
CREATE INDEX `idx_support_sessions_admin_created` ON `support_sessions` (`admin_user_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `audit_events` (
  `id` text PRIMARY KEY NOT NULL,
  `actor_type` text NOT NULL,
  `actor_id` text,
  `action` text NOT NULL,
  `target_type` text NOT NULL,
  `target_id` text,
  `detail_json` text DEFAULT '{}' NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_audit_created` ON `audit_events` (`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_audit_target` ON `audit_events` (`target_type`,`target_id`,`created_at`);
--> statement-breakpoint
PRAGMA optimize;
