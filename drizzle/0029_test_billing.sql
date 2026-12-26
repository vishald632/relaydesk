CREATE TABLE test_billing_subscriptions (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider_plan_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  billing_interval TEXT NOT NULL,
  provider_id TEXT UNIQUE,
  checkout_url TEXT,
  status TEXT NOT NULL,
  provider_updated_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_test_billing_open_workspace ON test_billing_subscriptions(workspace_id)
  WHERE status NOT IN ('cancelled','completed','expired','failed');
--> statement-breakpoint
CREATE TABLE test_billing_events (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  provider_subscription_id TEXT,
  provider_payment_id TEXT,
  amount_minor INTEGER,
  event_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_test_billing_event_subscription ON test_billing_events(provider_subscription_id,event_at);
--> statement-breakpoint
CREATE INDEX idx_test_billing_event_payment ON test_billing_events(provider_payment_id,event_at);
