CREATE TABLE IF NOT EXISTS reader_daily (
 day TEXT NOT NULL,locale TEXT NOT NULL,surface TEXT NOT NULL CHECK(surface IN ('home','topic','subtopic','story')),
 responses INTEGER NOT NULL CHECK(responses>0),PRIMARY KEY(day,locale,surface)
);
CREATE TABLE IF NOT EXISTS search_sync (
 service TEXT PRIMARY KEY,attempted_at TEXT NOT NULL,last_success TEXT,
 state TEXT NOT NULL, next_at TEXT NOT NULL,day TEXT NOT NULL,attempts INTEGER NOT NULL,
 evidence TEXT
);
CREATE TABLE IF NOT EXISTS search_samples (
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE, version INTEGER NOT NULL, revision INTEGER NOT NULL,
 checked_at TEXT NOT NULL, age_hours INTEGER NOT NULL, window_hours INTEGER,
 verdict TEXT NOT NULL, coverage TEXT,robots TEXT,indexing_state TEXT,fetch_state TEXT,
 last_crawl TEXT,declared TEXT,selected TEXT,in_sitemap INTEGER NOT NULL,
 diagnosis TEXT NOT NULL,PRIMARY KEY(story,version,revision,checked_at)
);
CREATE TABLE IF NOT EXISTS search_devices (
 day TEXT NOT NULL,locale TEXT NOT NULL,device TEXT NOT NULL,country TEXT NOT NULL,
 clicks INTEGER NOT NULL, impressions INTEGER NOT NULL,position REAL,updated_at TEXT NOT NULL,
 PRIMARY KEY(day,locale,device,country)
);
CREATE INDEX IF NOT EXISTS discovery_state_age ON discovery_outbox(state,created_at);
