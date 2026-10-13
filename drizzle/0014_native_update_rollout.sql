CREATE TABLE `agent_update_releases` (
	`version` text PRIMARY KEY NOT NULL,
	`sha256` text NOT NULL,
	`publisher_thumbprint` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`published_at` integer NOT NULL,
	`active` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `agent_update_policy` (
	`id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT 0 NOT NULL,
	`rollout_percent` integer DEFAULT 0 NOT NULL,
	`auto_pause_failures` integer DEFAULT 3 NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `agent_update_policy` (`id`,`enabled`,`rollout_percent`,`auto_pause_failures`,`updated_at`) VALUES ('global',0,0,3,0);
--> statement-breakpoint
CREATE TABLE `agent_update_assignments` (
	`device_id` text PRIMARY KEY NOT NULL,
	`ring` text DEFAULT 'general' NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `agent_update_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`device_id` text NOT NULL,
	`from_version` text,
	`target_version` text NOT NULL,
	`status` text DEFAULT 'offered' NOT NULL,
	`message` text,
	`offered_at` integer NOT NULL,
	`started_at` integer,
	`completed_at` integer,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_agent_update_attempt_device_target` ON `agent_update_attempts` (`device_id`,`target_version`);
--> statement-breakpoint
CREATE INDEX `idx_agent_update_attempt_status_time` ON `agent_update_attempts` (`status`,`offered_at`);
--> statement-breakpoint
PRAGMA optimize;
