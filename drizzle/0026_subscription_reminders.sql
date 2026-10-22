-- Additive: existing companies stay opted out; no subscription or identity changes.
CREATE TABLE subscription_reminder_policies (
 workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 recipient_id TEXT REFERENCES technicians(id),
 stages_json TEXT NOT NULL DEFAULT '[7,3,1,0]',
 revision INTEGER NOT NULL DEFAULT 1,
 updated_at INTEGER NOT NULL,
 updated_by TEXT NOT NULL,
 change_id TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE subscription_reminders (
 id TEXT PRIMARY KEY,
 workspace_id TEXT NOT NULL REFERENCES workspaces(id),
 subscription_revision INTEGER NOT NULL,
 subscription_status TEXT NOT NULL,
 subscription_expires_at INTEGER NOT NULL,
 stage INTEGER NOT NULL CHECK(stage IN (7,3,1,0)),
 recipient_id TEXT NOT NULL REFERENCES technicians(id),
 outbox_id TEXT NOT NULL UNIQUE,
 created_at INTEGER NOT NULL,
 UNIQUE(workspace_id,subscription_revision,stage)
);
--> statement-breakpoint
CREATE INDEX idx_subscription_reminders_workspace ON subscription_reminders(workspace_id,created_at);
--> statement-breakpoint
CREATE INDEX idx_subscription_expiry ON workspace_subscriptions(status,expires_at);
