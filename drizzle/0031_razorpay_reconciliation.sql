ALTER TABLE razorpay_subscriptions ADD COLUMN reconcile_after INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE razorpay_payments ADD COLUMN reconcile_after INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE INDEX idx_razorpay_subscription_reconciliation ON razorpay_subscriptions(mode,reconcile_after,created_at);
--> statement-breakpoint
CREATE INDEX idx_razorpay_payment_reconciliation ON razorpay_payments(mode,reconcile_after,cycle_end);
