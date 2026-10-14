-- Additive upgrade: existing plans retain all customer features.
ALTER TABLE subscription_plans ADD COLUMN features_json text NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE subscription_plans ADD COLUMN price_minor integer CHECK(price_minor IS NULL OR price_minor >= 0);
--> statement-breakpoint
ALTER TABLE subscription_plans ADD COLUMN currency text NOT NULL DEFAULT 'INR';
--> statement-breakpoint
ALTER TABLE subscription_plans ADD COLUMN billing_interval text NOT NULL DEFAULT 'month' CHECK(billing_interval IN ('month','year'));
--> statement-breakpoint
UPDATE subscription_plans SET name='Starter' WHERE id='starter' AND name='Starter beta';
--> statement-breakpoint
UPDATE subscription_plans SET name='Team' WHERE id='team' AND name='Team beta';
--> statement-breakpoint
UPDATE subscription_plans SET name='Business' WHERE id='business' AND name='Business beta';
--> statement-breakpoint
UPDATE subscription_plans SET name='Owner access' WHERE id='internal' AND name='Owner beta';
