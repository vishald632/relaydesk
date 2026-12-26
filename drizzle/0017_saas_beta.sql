-- D1 remote parsing requires parentheses around CASE expressions in trigger bodies.
-- Keep uppercase BEGIN and LF line endings. See cloudflare/workers-sdk issue #4727.
-- Existing resources stay in the original workspace. Tenant administrators do
-- not receive platform privileges; only the earliest existing administrator does.
CREATE TABLE workspaces (
 id text PRIMARY KEY NOT NULL, name text NOT NULL, status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
 created_at integer NOT NULL, updated_at integer NOT NULL
);
--> statement-breakpoint
INSERT INTO workspaces VALUES ('global','RelayDesk owner workspace','active',0,0);
--> statement-breakpoint
CREATE TABLE subscription_plans (
 id text PRIMARY KEY NOT NULL, name text NOT NULL, device_limit integer NOT NULL CHECK(device_limit>0),
 technician_limit integer NOT NULL CHECK(technician_limit>0), trial_days integer NOT NULL CHECK(trial_days BETWEEN 1 AND 90),
 public integer NOT NULL DEFAULT 1, updated_at integer NOT NULL
);
--> statement-breakpoint
INSERT INTO subscription_plans VALUES ('internal','Owner beta',1000000,1000000,14,0,0),('starter','Starter beta',10,2,14,1,0),('team','Team beta',100,10,14,1,0),('business','Business beta',1000,50,14,1,0);
--> statement-breakpoint
CREATE TABLE workspace_subscriptions (
 workspace_id text PRIMARY KEY NOT NULL REFERENCES workspaces(id), plan_id text NOT NULL REFERENCES subscription_plans(id),
 status text NOT NULL CHECK(status IN ('trialing','active','past_due','cancelled')), expires_at integer NOT NULL,
 billing_mode text NOT NULL DEFAULT 'manual' CHECK(billing_mode='manual'), revision integer NOT NULL DEFAULT 1,
 updated_at integer NOT NULL, updated_by text, change_id text
);
--> statement-breakpoint
INSERT INTO workspace_subscriptions VALUES ('global','internal','active',253402300799000,'manual',1,0,NULL,NULL);
--> statement-breakpoint
CREATE TABLE subscription_events (
 id text PRIMARY KEY NOT NULL, workspace_id text NOT NULL REFERENCES workspaces(id), actor_user_id text NOT NULL,
 action text NOT NULL, detail_json text NOT NULL DEFAULT '{}', created_at integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_subscription_events_workspace ON subscription_events(workspace_id,created_at);
--> statement-breakpoint
ALTER TABLE devices ADD COLUMN workspace_id text NOT NULL DEFAULT 'global';
--> statement-breakpoint
CREATE INDEX idx_devices_workspace ON devices(workspace_id);
--> statement-breakpoint
ALTER TABLE technicians ADD COLUMN workspace_id text NOT NULL DEFAULT 'global';
--> statement-breakpoint
CREATE INDEX idx_technicians_workspace ON technicians(workspace_id);
--> statement-breakpoint
ALTER TABLE install_invites ADD COLUMN workspace_id text NOT NULL DEFAULT 'global';
--> statement-breakpoint
CREATE INDEX idx_install_invites_workspace ON install_invites(workspace_id);
--> statement-breakpoint
ALTER TABLE support_sessions ADD COLUMN workspace_id text NOT NULL DEFAULT 'global';
--> statement-breakpoint
CREATE INDEX idx_support_sessions_workspace ON support_sessions(workspace_id);
--> statement-breakpoint
ALTER TABLE device_groups ADD COLUMN workspace_id text NOT NULL DEFAULT 'global';
--> statement-breakpoint
CREATE INDEX idx_device_groups_workspace ON device_groups(workspace_id);
--> statement-breakpoint
ALTER TABLE automation_jobs ADD COLUMN workspace_id text NOT NULL DEFAULT 'global';
--> statement-breakpoint
CREATE INDEX idx_automation_jobs_workspace ON automation_jobs(workspace_id);
--> statement-breakpoint
ALTER TABLE audit_events ADD COLUMN workspace_id text NOT NULL DEFAULT 'global';
--> statement-breakpoint
CREATE INDEX idx_audit_events_workspace ON audit_events(workspace_id);
--> statement-breakpoint
ALTER TABLE security_events ADD COLUMN workspace_id text NOT NULL DEFAULT 'global';
--> statement-breakpoint
CREATE INDEX idx_security_events_workspace ON security_events(workspace_id);
--> statement-breakpoint
ALTER TABLE technicians ADD COLUMN platform_admin integer NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE technicians SET platform_admin = 1 WHERE id = (SELECT id FROM technicians WHERE role = 'administrator' AND status = 'active' ORDER BY created_at,id LIMIT 1);
--> statement-breakpoint
CREATE TRIGGER saas_devices_insert BEFORE INSERT ON devices WHEN NEW.revoked_at IS NULL
BEGIN
 SELECT (CASE WHEN NOT EXISTS (SELECT 1 FROM workspaces WHERE id=NEW.workspace_id) THEN RAISE(ABORT,'SAAS_WORKSPACE_NOT_FOUND') END);
 SELECT (CASE WHEN NOT EXISTS (SELECT 1 FROM workspace_subscriptions s JOIN workspaces w ON w.id=s.workspace_id WHERE s.workspace_id=NEW.workspace_id AND w.status='active' AND s.status IN ('active','trialing') AND s.expires_at>unixepoch()*1000) THEN RAISE(ABORT,'SAAS_SUBSCRIPTION_INACTIVE') END);
 SELECT (CASE WHEN (SELECT COUNT(*) FROM devices WHERE workspace_id=NEW.workspace_id AND revoked_at IS NULL) >= (SELECT p.device_limit FROM workspace_subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.workspace_id=NEW.workspace_id) THEN RAISE(ABORT,'SAAS_DEVICE_LIMIT') END);
END;
--> statement-breakpoint
CREATE TRIGGER saas_devices_update BEFORE UPDATE ON devices WHEN OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL
BEGIN
 SELECT (CASE WHEN NOT EXISTS (SELECT 1 FROM workspaces WHERE id=NEW.workspace_id) THEN RAISE(ABORT,'SAAS_WORKSPACE_NOT_FOUND') END);
 SELECT (CASE WHEN NOT EXISTS (SELECT 1 FROM workspace_subscriptions s JOIN workspaces w ON w.id=s.workspace_id WHERE s.workspace_id=NEW.workspace_id AND w.status='active' AND s.status IN ('active','trialing') AND s.expires_at>unixepoch()*1000) THEN RAISE(ABORT,'SAAS_SUBSCRIPTION_INACTIVE') END);
 SELECT (CASE WHEN (SELECT COUNT(*) FROM devices WHERE workspace_id=NEW.workspace_id AND revoked_at IS NULL) >= (SELECT p.device_limit FROM workspace_subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.workspace_id=NEW.workspace_id) THEN RAISE(ABORT,'SAAS_DEVICE_LIMIT') END);
END;
--> statement-breakpoint
CREATE TRIGGER saas_devices_no_move BEFORE UPDATE OF workspace_id ON devices WHEN NEW.workspace_id != OLD.workspace_id BEGIN SELECT RAISE(ABORT,'SAAS_WORKSPACE_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER saas_technicians_insert BEFORE INSERT ON technicians WHEN NEW.status = 'active'
BEGIN
 SELECT (CASE WHEN NOT EXISTS (SELECT 1 FROM workspaces WHERE id=NEW.workspace_id) THEN RAISE(ABORT,'SAAS_WORKSPACE_NOT_FOUND') END);
 SELECT (CASE WHEN NOT EXISTS (SELECT 1 FROM workspace_subscriptions s JOIN workspaces w ON w.id=s.workspace_id WHERE s.workspace_id=NEW.workspace_id AND w.status='active' AND s.status IN ('active','trialing') AND s.expires_at>unixepoch()*1000) THEN RAISE(ABORT,'SAAS_SUBSCRIPTION_INACTIVE') END);
 SELECT (CASE WHEN (SELECT COUNT(*) FROM technicians WHERE workspace_id=NEW.workspace_id AND status = 'active') >= (SELECT p.technician_limit FROM workspace_subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.workspace_id=NEW.workspace_id) THEN RAISE(ABORT,'SAAS_TECHNICIAN_LIMIT') END);
END;
--> statement-breakpoint
CREATE TRIGGER saas_technicians_update BEFORE UPDATE ON technicians WHEN OLD.status != 'active' AND NEW.status = 'active'
BEGIN
 SELECT (CASE WHEN NOT EXISTS (SELECT 1 FROM workspaces WHERE id=NEW.workspace_id) THEN RAISE(ABORT,'SAAS_WORKSPACE_NOT_FOUND') END);
 SELECT (CASE WHEN NOT EXISTS (SELECT 1 FROM workspace_subscriptions s JOIN workspaces w ON w.id=s.workspace_id WHERE s.workspace_id=NEW.workspace_id AND w.status='active' AND s.status IN ('active','trialing') AND s.expires_at>unixepoch()*1000) THEN RAISE(ABORT,'SAAS_SUBSCRIPTION_INACTIVE') END);
 SELECT (CASE WHEN (SELECT COUNT(*) FROM technicians WHERE workspace_id=NEW.workspace_id AND status = 'active') >= (SELECT p.technician_limit FROM workspace_subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.workspace_id=NEW.workspace_id) THEN RAISE(ABORT,'SAAS_TECHNICIAN_LIMIT') END);
END;
--> statement-breakpoint
CREATE TRIGGER saas_technicians_no_move BEFORE UPDATE OF workspace_id ON technicians WHEN NEW.workspace_id != OLD.workspace_id BEGIN SELECT RAISE(ABORT,'SAAS_WORKSPACE_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER saas_subscription_downgrade BEFORE UPDATE OF plan_id ON workspace_subscriptions
BEGIN
 SELECT (CASE WHEN (SELECT COUNT(*) FROM devices WHERE workspace_id=NEW.workspace_id AND revoked_at IS NULL)>(SELECT device_limit FROM subscription_plans WHERE id=NEW.plan_id) OR (SELECT COUNT(*) FROM technicians WHERE workspace_id=NEW.workspace_id AND status='active')>(SELECT technician_limit FROM subscription_plans WHERE id=NEW.plan_id) THEN RAISE(ABORT,'SAAS_PLAN_BELOW_USAGE') END);
END;
--> statement-breakpoint
CREATE TRIGGER saas_plan_limits BEFORE UPDATE OF device_limit,technician_limit ON subscription_plans
BEGIN
 SELECT (CASE WHEN EXISTS(SELECT 1 FROM workspace_subscriptions s WHERE s.plan_id=NEW.id AND ((SELECT COUNT(*) FROM devices WHERE workspace_id=s.workspace_id AND revoked_at IS NULL)>NEW.device_limit OR (SELECT COUNT(*) FROM technicians WHERE workspace_id=s.workspace_id AND status='active')>NEW.technician_limit)) THEN RAISE(ABORT,'SAAS_PLAN_BELOW_USAGE') END);
END;
--> statement-breakpoint
CREATE TRIGGER saas_last_administrator BEFORE UPDATE OF role,status ON technicians
WHEN OLD.role='administrator' AND OLD.status='active' AND (NEW.role!='administrator' OR NEW.status!='active')
BEGIN
 SELECT (CASE WHEN NOT EXISTS(SELECT 1 FROM technicians WHERE workspace_id=OLD.workspace_id AND id!=OLD.id AND role='administrator' AND status='active') THEN RAISE(ABORT,'SAAS_LAST_ADMIN') END);
END;
--> statement-breakpoint
PRAGMA optimize;
