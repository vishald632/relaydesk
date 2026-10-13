ALTER TABLE `devices` ADD COLUMN `pending_secret_hash` text;
--> statement-breakpoint
CREATE TABLE `technicians` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text,
  `email` text NOT NULL,
  `name` text NOT NULL,
  `role` text DEFAULT 'viewer' NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `totp_secret_encrypted` text,
  `totp_enabled` integer DEFAULT 0 NOT NULL,
  `created_at` integer NOT NULL,
  `last_login_at` integer,
  `last_activity_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_technicians_user` ON `technicians` (`user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_technicians_email` ON `technicians` (`email`);
--> statement-breakpoint
CREATE TABLE `security_sessions` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `token_hash` text NOT NULL,
  `ip_hash` text NOT NULL,
  `user_agent` text,
  `created_at` integer NOT NULL,
  `last_seen_at` integer NOT NULL,
  `expires_at` integer NOT NULL,
  `reauth_until` integer DEFAULT 0 NOT NULL,
  `revoked_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_security_sessions_token` ON `security_sessions` (`token_hash`);
--> statement-breakpoint
CREATE INDEX `idx_security_sessions_user_active` ON `security_sessions` (`user_id`,`revoked_at`,`expires_at`);
--> statement-breakpoint
CREATE TABLE `security_settings` (
  `id` text PRIMARY KEY NOT NULL,
  `session_timeout_minutes` integer DEFAULT 30 NOT NULL,
  `sensitive_reauth_minutes` integer DEFAULT 5 NOT NULL,
  `ip_allowlist` text DEFAULT '' NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `security_settings` (`id`,`session_timeout_minutes`,`sensitive_reauth_minutes`,`ip_allowlist`,`updated_at`) VALUES ('global',30,5,'',0);
--> statement-breakpoint
CREATE TABLE `device_groups` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `created_by` text NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `device_group_members` (
  `group_id` text NOT NULL,
  `device_id` text NOT NULL,
  PRIMARY KEY (`group_id`,`device_id`),
  FOREIGN KEY (`group_id`) REFERENCES `device_groups`(`id`) ON DELETE cascade,
  FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `device_permissions` (
  `technician_id` text NOT NULL,
  `device_id` text NOT NULL,
  `can_view` integer DEFAULT 1 NOT NULL,
  `can_control` integer DEFAULT 0 NOT NULL,
  PRIMARY KEY (`technician_id`,`device_id`),
  FOREIGN KEY (`technician_id`) REFERENCES `technicians`(`id`) ON DELETE cascade,
  FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `group_permissions` (
  `technician_id` text NOT NULL,
  `group_id` text NOT NULL,
  `can_view` integer DEFAULT 1 NOT NULL,
  `can_control` integer DEFAULT 0 NOT NULL,
  PRIMARY KEY (`technician_id`,`group_id`),
  FOREIGN KEY (`technician_id`) REFERENCES `technicians`(`id`) ON DELETE cascade,
  FOREIGN KEY (`group_id`) REFERENCES `device_groups`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `security_events` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text,
  `email` text,
  `event_type` text NOT NULL,
  `ip_hash` text,
  `detail_json` text DEFAULT '{}' NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_security_events_created` ON `security_events` (`created_at`);
--> statement-breakpoint
PRAGMA optimize;
