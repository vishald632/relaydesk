ALTER TABLE devices ADD COLUMN access_policy_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE devices ADD COLUMN service_status_json TEXT NOT NULL DEFAULT '{}';
