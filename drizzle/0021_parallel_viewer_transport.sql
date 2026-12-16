-- Prepared transports share the viewer's ownership, generation and cleanup lifecycle.
ALTER TABLE realtime_tracks ADD COLUMN transport_channel_id integer;
--> statement-breakpoint
-- 0: legacy, 1: offer, 2: answered, 3: attaching, 4: media, 5: answering.
ALTER TABLE realtime_tracks ADD COLUMN transport_state integer NOT NULL DEFAULT 0;
