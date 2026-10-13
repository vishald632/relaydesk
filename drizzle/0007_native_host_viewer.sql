CREATE TABLE `native_launch_sessions` (
  `id` text PRIMARY KEY NOT NULL,
  `ticket_hash` text NOT NULL,
  `session_hash` text,
  `device_id` text NOT NULL,
  `user_id` text NOT NULL,
  `technician_id` text NOT NULL,
  `role` text NOT NULL,
  `ip_hash` text NOT NULL,
  `created_at` integer NOT NULL,
  `ticket_expires_at` integer NOT NULL,
  `session_expires_at` integer NOT NULL,
  `redeemed_at` integer,
  `revoked_at` integer,
  FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_native_launch_ticket` ON `native_launch_sessions` (`ticket_hash`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_native_launch_session` ON `native_launch_sessions` (`session_hash`);
--> statement-breakpoint
CREATE INDEX `idx_native_launch_expiry` ON `native_launch_sessions` (`session_expires_at`);
--> statement-breakpoint
PRAGMA optimize;
