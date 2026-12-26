CREATE TABLE platform_support_grants (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_technician_id TEXT NOT NULL REFERENCES technicians(id) ON DELETE CASCADE,
  granted_by TEXT NOT NULL,
  can_control INTEGER NOT NULL DEFAULT 0 CHECK (can_control IN (0, 1)),
  can_record INTEGER NOT NULL DEFAULT 0 CHECK (can_record IN (0, 1)),
  can_delete_recordings INTEGER NOT NULL DEFAULT 0 CHECK (can_delete_recordings IN (0, 1)),
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, owner_technician_id)
);
