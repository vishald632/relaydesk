CREATE TABLE connection_events (
  id TEXT PRIMARY KEY NOT NULL,
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  viewer_id TEXT NOT NULL,
  actor_user_id TEXT,
  source TEXT NOT NULL CHECK (source IN ('browser', 'agent')),
  generation INTEGER NOT NULL DEFAULT 0,
  layer TEXT NOT NULL,
  code TEXT NOT NULL,
  severity TEXT NOT NULL,
  message TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_connection_events_device_time ON connection_events(device_id, created_at);
--> statement-breakpoint
CREATE INDEX idx_connection_events_time ON connection_events(created_at);
