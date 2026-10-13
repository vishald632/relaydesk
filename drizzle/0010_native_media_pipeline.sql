ALTER TABLE `realtime_streams` ADD `actual_fps` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `realtime_streams` ADD `actual_width` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `realtime_streams` ADD `actual_height` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `realtime_streams` ADD `actual_bitrate_kbps` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `realtime_streams` ADD `quality_profile` text;
--> statement-breakpoint
ALTER TABLE `realtime_streams` ADD `transport_path` text;
--> statement-breakpoint
ALTER TABLE `realtime_streams` ADD `telemetry_at` integer;
--> statement-breakpoint
PRAGMA optimize;
