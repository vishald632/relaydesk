ALTER TABLE account_signup_requests ADD COLUMN phase TEXT NOT NULL DEFAULT 'link';
--> statement-breakpoint
ALTER TABLE razorpay_subscriptions ADD COLUMN trial_end INTEGER;
