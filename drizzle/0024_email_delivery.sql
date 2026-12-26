-- Signed provider receipts are independent of short-lived encrypted send payloads.
CREATE TABLE account_email_delivery_events (
 id text PRIMARY KEY NOT NULL,
 provider_id text NOT NULL,
 status text NOT NULL CHECK(status IN ('provider_accepted','delayed','delivered','failed','bounced','complained')),
 priority integer NOT NULL,
 occurred_at integer NOT NULL,
 received_at integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_email_delivery_provider ON account_email_delivery_events(provider_id,priority DESC,occurred_at DESC,id DESC);
--> statement-breakpoint
CREATE INDEX idx_email_delivery_retention ON account_email_delivery_events(received_at);
--> statement-breakpoint
CREATE INDEX idx_email_outbox_provider ON account_email_outbox(provider_id);
--> statement-breakpoint
CREATE INDEX idx_email_outbox_invitation ON account_email_outbox(token_hash,token_kind,created_at DESC,id DESC);
