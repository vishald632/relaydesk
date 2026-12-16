-- No account, password, platform authority or device assignment exists before acceptance.
CREATE TABLE team_invitations (
 id TEXT PRIMARY KEY NOT NULL,
 workspace_id TEXT NOT NULL REFERENCES workspaces(id),
 email TEXT NOT NULL CHECK(email=lower(email)),
 name TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('administrator','technician','viewer')),
 token_hash TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','revoked','expired')),
 created_by TEXT NOT NULL REFERENCES technicians(id),
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 last_sent_at INTEGER NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 accepted_at INTEGER,
 accepted_technician_id TEXT
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_team_invitation_pending ON team_invitations(workspace_id,email) WHERE status='pending';
--> statement-breakpoint
CREATE INDEX idx_team_invitation_workspace_time ON team_invitations(workspace_id,created_at,id);
