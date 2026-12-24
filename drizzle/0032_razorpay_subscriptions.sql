CREATE TABLE razorpay_subscriptions (
  id TEXT PRIMARY KEY NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('test','live')),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
  provider_plan_id TEXT NOT NULL,
  provider_id TEXT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  billing_interval TEXT NOT NULL CHECK (billing_interval IN ('month','year')),
  billing_cycles INTEGER NOT NULL,
  license_revision INTEGER NOT NULL,
  paid_through INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  checkout_url TEXT,
  cancel_scheduled INTEGER NOT NULL DEFAULT 0,
  provider_updated_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (mode,provider_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_razorpay_open_workspace ON razorpay_subscriptions(mode,workspace_id)
  WHERE status NOT IN ('cancelled','completed','expired');
--> statement-breakpoint
CREATE INDEX idx_razorpay_workspace ON razorpay_subscriptions(mode,workspace_id,created_at);
--> statement-breakpoint
CREATE TABLE razorpay_events (
  mode TEXT NOT NULL,
  id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  checkout_id TEXT REFERENCES razorpay_subscriptions(id),
  payment_id TEXT,
  event_at INTEGER NOT NULL,
  PRIMARY KEY (mode,id)
);
--> statement-breakpoint
CREATE INDEX idx_razorpay_events_checkout ON razorpay_events(checkout_id,event_at);
--> statement-breakpoint
CREATE TABLE razorpay_payments (
  mode TEXT NOT NULL,
  id TEXT NOT NULL,
  checkout_id TEXT NOT NULL REFERENCES razorpay_subscriptions(id),
  amount_minor INTEGER NOT NULL,
  cycle_end INTEGER NOT NULL,
  receipt TEXT NOT NULL,
  access_applied INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (mode,id)
);
--> statement-breakpoint
CREATE INDEX idx_razorpay_payments_checkout ON razorpay_payments(checkout_id,cycle_end);
--> statement-breakpoint
CREATE TABLE razorpay_refunds (
  mode TEXT NOT NULL,
  id TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  PRIMARY KEY (mode,id)
);
--> statement-breakpoint
CREATE INDEX idx_razorpay_refunds_payment ON razorpay_refunds(mode,payment_id);
