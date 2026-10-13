CREATE TABLE `realtime_streams` (
  `device_id` text PRIMARY KEY NOT NULL,
  `desired_active` integer DEFAULT 0 NOT NULL,
  `generation` integer DEFAULT 0 NOT NULL,
  `target_fps` integer DEFAULT 60 NOT NULL,
  `max_width` integer DEFAULT 1920 NOT NULL,
  `monitor_id` text DEFAULT 'display-0' NOT NULL,
  `publisher_session_id` text,
  `publisher_mid` text,
  `publisher_connected_at` integer,
  `lease_until` integer DEFAULT 0 NOT NULL,
  `agent_seen_at` integer DEFAULT 0 NOT NULL,
  `local_paused` integer DEFAULT 0 NOT NULL,
  `last_error` text,
  `updated_at` integer NOT NULL,
  FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_realtime_streams_active_updated` ON `realtime_streams` (`desired_active`,`updated_at`);
--> statement-breakpoint
CREATE TABLE `realtime_tracks` (
  `session_id` text PRIMARY KEY NOT NULL,
  `device_id` text NOT NULL REFERENCES `devices`(`id`) ON DELETE cascade,
  `owner_user_id` text NOT NULL,
  `generation` integer NOT NULL,
  `role` text NOT NULL,
  `mid` text NOT NULL,
  `close_pending` integer DEFAULT 0 NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_realtime_tracks_device_pending` ON `realtime_tracks` (`device_id`,`close_pending`);
--> statement-breakpoint
PRAGMA optimize;
