ALTER TABLE native_launch_sessions ADD COLUMN parent_session_id TEXT;
--> statement-breakpoint
ALTER TABLE native_launch_sessions ADD COLUMN view_only INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE native_launch_sessions ADD COLUMN last_seen_at INTEGER;
--> statement-breakpoint
CREATE INDEX idx_native_launch_parent ON native_launch_sessions(parent_session_id);
