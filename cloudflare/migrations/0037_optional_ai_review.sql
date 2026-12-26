-- A null mark means staff review only. No retroactive consent.
-- The exact notice version is stored on the initial submission, not on a device.
ALTER TABLE write_revisions ADD COLUMN ai_opt_in_since TEXT;
ALTER TABLE reader_comments ADD COLUMN ai_opt_in_since TEXT;
ALTER TABLE automation_controls ADD COLUMN live_enabled INTEGER NOT NULL DEFAULT 0 CHECK(live_enabled IN (0,1));
