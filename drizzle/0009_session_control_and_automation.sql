CREATE TABLE `device_control_leases` (
  `device_id` text PRIMARY KEY NOT NULL,
  `session_id` text NOT NULL,
  `technician_id` text NOT NULL,
  `technician_name` text NOT NULL,
  `acquired_at` integer NOT NULL,
  `last_seen_at` integer NOT NULL,
  `expires_at` integer NOT NULL,
  FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_device_control_leases_expiry` ON `device_control_leases` (`expires_at`);
--> statement-breakpoint
CREATE TABLE `automation_jobs` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `operation_type` text NOT NULL,
  `device_ids_json` text DEFAULT '[]' NOT NULL,
  `status` text DEFAULT 'draft' NOT NULL,
  `maintenance_window` text,
  `retry_limit` integer DEFAULT 2 NOT NULL,
  `created_by` text NOT NULL,
  `created_at` integer NOT NULL,
  `started_at` integer,
  `completed_at` integer
);
--> statement-breakpoint
CREATE TABLE `automation_job_results` (
  `job_id` text NOT NULL,
  `device_id` text NOT NULL,
  `operation_job_id` text,
  `status` text DEFAULT 'pending' NOT NULL,
  `attempts` integer DEFAULT 0 NOT NULL,
  `result_json` text,
  `updated_at` integer NOT NULL,
  PRIMARY KEY (`job_id`,`device_id`),
  FOREIGN KEY (`job_id`) REFERENCES `automation_jobs`(`id`) ON DELETE cascade,
  FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE cascade
);
--> statement-breakpoint
PRAGMA optimize;
