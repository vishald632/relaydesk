CREATE TABLE IF NOT EXISTS realtime_viewer_leases (
  id TEXT PRIMARY KEY NOT NULL,
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL,
  security_session_id TEXT NOT NULL,
  generation INTEGER NOT NULL,
  subscriber_session_id TEXT,
  expires_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_realtime_viewers_device_expiry ON realtime_viewer_leases(device_id, expires_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_realtime_viewers_security_session ON realtime_viewer_leases(security_session_id);
--> statement-breakpoint
PRAGMA optimize;
