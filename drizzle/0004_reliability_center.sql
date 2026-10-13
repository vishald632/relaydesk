ALTER TABLE `devices` ADD COLUMN `diagnostics_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
PRAGMA optimize;
