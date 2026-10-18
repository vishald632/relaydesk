-- Existing company accounts and manual setup links are preserved until an owner sends email setup.
CREATE TABLE company_setup_invitations (
 workspace_id TEXT PRIMARY KEY NOT NULL REFERENCES workspaces(id),
 technician_id TEXT NOT NULL REFERENCES technicians(id),
 email TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 issued_by TEXT NOT NULL REFERENCES technicians(id),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','revoked','accepted')),
 revision INTEGER NOT NULL DEFAULT 1,
 created_at INTEGER NOT NULL,
 last_sent_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 accepted_at INTEGER
);
