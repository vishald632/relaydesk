ALTER TABLE realtime_viewer_leases ADD COLUMN shared_input INTEGER NOT NULL DEFAULT 0 CHECK (shared_input IN (0, 1));
