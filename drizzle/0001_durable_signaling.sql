CREATE TABLE `signal_messages` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `session_id` text NOT NULL,
  `sender_role` text NOT NULL,
  `recipient_role` text NOT NULL,
  `payload_json` text NOT NULL,
  `created_at` integer NOT NULL,
  FOREIGN KEY (`session_id`) REFERENCES `support_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_signal_messages_recipient_cursor` ON `signal_messages` (`session_id`,`recipient_role`,`id`);
--> statement-breakpoint
CREATE INDEX `idx_signal_messages_created_at` ON `signal_messages` (`created_at`);
--> statement-breakpoint
PRAGMA optimize;
