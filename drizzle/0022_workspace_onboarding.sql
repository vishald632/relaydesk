-- Durable observational milestone; independent of seven-day connection history cleanup.
CREATE TABLE workspace_onboarding (
 workspace_id TEXT PRIMARY KEY NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 first_video_at INTEGER NOT NULL CHECK(first_video_at>0)
);
--> statement-breakpoint
-- Existing authorized browser reports are retained without manufacturing success.
INSERT INTO workspace_onboarding(workspace_id,first_video_at)
 SELECT d.workspace_id,MIN(e.created_at) FROM connection_events e JOIN devices d ON d.id=e.device_id
 WHERE e.code='first_frame' AND e.source='browser' AND e.created_at>0
 GROUP BY d.workspace_id;
