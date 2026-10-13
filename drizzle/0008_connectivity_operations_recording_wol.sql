ALTER TABLE `devices` ADD COLUMN `wol_mac` text;
--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `wol_broadcast` text;
--> statement-breakpoint
CREATE TABLE `operation_jobs` (
  `id` text PRIMARY KEY NOT NULL,
  `device_id` text NOT NULL,
  `actor_user_id` text NOT NULL,
  `operation_type` text NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `request_json` text DEFAULT '{}' NOT NULL,
  `result_json` text,
  `created_at` integer NOT NULL,
  `started_at` integer,
  `completed_at` integer,
  `expires_at` integer NOT NULL,
  FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_operation_jobs_device_created` ON `operation_jobs` (`device_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `recording_policies` (
  `id` text PRIMARY KEY NOT NULL,
  `enabled` integer DEFAULT 0 NOT NULL,
  `retention_days` integer DEFAULT 7 NOT NULL,
  `require_reason` integer DEFAULT 1 NOT NULL,
  `allow_download` integer DEFAULT 0 NOT NULL,
  `max_duration_minutes` integer DEFAULT 30 NOT NULL,
  `updated_by` text,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `recording_policies` (`id`,`enabled`,`retention_days`,`require_reason`,`allow_download`,`max_duration_minutes`,`updated_at`) VALUES ('global',0,7,1,0,30,0);
--> statement-breakpoint
CREATE TABLE `session_recordings` (
  `id` text PRIMARY KEY NOT NULL,
  `device_id` text NOT NULL,
  `actor_user_id` text NOT NULL,
  `reason` text,
  `status` text DEFAULT 'recording' NOT NULL,
  `object_key` text,
  `mime_type` text,
  `size_bytes` integer DEFAULT 0 NOT NULL,
  `started_at` integer NOT NULL,
  `completed_at` integer,
  `expires_at` integer NOT NULL,
  `error_message` text,
  FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_session_recordings_device_started` ON `session_recordings` (`device_id`,`started_at`);
--> statement-breakpoint
CREATE INDEX `idx_session_recordings_expiry` ON `session_recordings` (`expires_at`);
--> statement-breakpoint
CREATE TABLE `wake_attempts` (
  `id` text PRIMARY KEY NOT NULL,
  `target_device_id` text NOT NULL,
  `relay_device_id` text NOT NULL,
  `actor_user_id` text NOT NULL,
  `mac_address` text NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `result_json` text,
  `created_at` integer NOT NULL,
  `completed_at` integer,
  FOREIGN KEY (`target_device_id`) REFERENCES `devices`(`id`) ON DELETE cascade,
  FOREIGN KEY (`relay_device_id`) REFERENCES `devices`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_wake_attempts_target_created` ON `wake_attempts` (`target_device_id`,`created_at`);
--> statement-breakpoint
PRAGMA optimize;
