-- Preserve existing accounts and authenticators. Enforcement is enabled separately.
ALTER TABLE technicians ADD COLUMN mfa_version integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE technicians ADD COLUMN totp_pending_encrypted text;
--> statement-breakpoint
ALTER TABLE technicians ADD COLUMN totp_pending_expires_at integer;
--> statement-breakpoint
ALTER TABLE technicians ADD COLUMN totp_last_step integer NOT NULL DEFAULT -1;
--> statement-breakpoint
ALTER TABLE technicians ADD COLUMN mfa_last_use text;
--> statement-breakpoint
CREATE TABLE mfa_login_challenges (
 token_hash text PRIMARY KEY NOT NULL, binding_hash text NOT NULL, technician_id text NOT NULL,
 password_hash text NOT NULL, mfa_version integer NOT NULL, ip_hash text NOT NULL,
 created_at integer NOT NULL, expires_at integer NOT NULL, attempts integer NOT NULL DEFAULT 0, used_by text
);
--> statement-breakpoint
CREATE INDEX idx_mfa_challenge_expiry ON mfa_login_challenges(expires_at);
--> statement-breakpoint
CREATE TABLE mfa_recovery_codes (
 technician_id text NOT NULL, code_hash text NOT NULL, created_at integer NOT NULL, used_by text,
 PRIMARY KEY(technician_id,code_hash)
);

--> statement-breakpoint
-- Expire old privileged confirmations without ending normal remote sessions.
UPDATE security_sessions SET reauth_until=0;
