ALTER TABLE technicians ADD COLUMN password_hash text;
--> statement-breakpoint
ALTER TABLE technicians ADD COLUMN password_updated_at integer;
--> statement-breakpoint
ALTER TABLE security_sessions ADD COLUMN auth_method text NOT NULL DEFAULT 'chatgpt';
--> statement-breakpoint
CREATE TABLE password_tokens (
 token_hash text PRIMARY KEY NOT NULL,
 technician_id text NOT NULL REFERENCES technicians(id) ON DELETE CASCADE,
 expires_at integer NOT NULL,
 used_by text,
 created_at integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_security_events_auth_rate ON security_events(event_type, created_at, email, ip_hash);
