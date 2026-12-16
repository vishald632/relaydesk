-- Existing accounts remain usable. New self-service accounts prove email ownership first.
ALTER TABLE technicians ADD COLUMN email_verified_at integer;
--> statement-breakpoint
CREATE TABLE account_signup_requests (
 token_hash text PRIMARY KEY NOT NULL, email text NOT NULL, name text NOT NULL, company_name text NOT NULL,
 plan_id text NOT NULL, created_at integer NOT NULL, expires_at integer NOT NULL, used_by text
);
--> statement-breakpoint
CREATE INDEX idx_signup_email ON account_signup_requests(email,created_at);
--> statement-breakpoint
CREATE TABLE account_email_attempts (
 id text PRIMARY KEY NOT NULL, email_hash text NOT NULL, ip_hash text NOT NULL, created_at integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_account_email_rate ON account_email_attempts(created_at,email_hash,ip_hash);
--> statement-breakpoint
CREATE TABLE account_email_outbox (
 id text PRIMARY KEY NOT NULL, kind text NOT NULL, recipient text NOT NULL, payload_encrypted text,
 token_hash text, token_kind text, created_at integer NOT NULL, expires_at integer NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed','cancelled')),
 attempts integer NOT NULL DEFAULT 0, next_attempt_at integer NOT NULL, lease_until integer NOT NULL DEFAULT 0,
 provider_id text, error_code text
);
--> statement-breakpoint
CREATE INDEX idx_email_outbox_due ON account_email_outbox(status,next_attempt_at,lease_until);
