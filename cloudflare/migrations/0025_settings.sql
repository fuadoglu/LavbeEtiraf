ALTER TABLE stories ADD COLUMN origin TEXT NOT NULL DEFAULT 'guest' CHECK(origin IN ('guest','staff','ai'));
CREATE TABLE staff_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 lock_version INTEGER NOT NULL CHECK(lock_version>=1),
 updated_by TEXT NOT NULL REFERENCES staff_users(id),
 updated_at INTEGER NOT NULL DEFAULT(unixepoch()),
 ga4_enabled INTEGER NOT NULL DEFAULT 0 CHECK(ga4_enabled IN (0,1)),
 ga4_measurement_id TEXT,
 ads_enabled INTEGER NOT NULL DEFAULT 0 CHECK(ads_enabled IN (0,1)),
 ads_txt_enabled INTEGER NOT NULL DEFAULT 0 CHECK(ads_txt_enabled IN (0,1)),
 adsense_client_id TEXT,
 story_slot_enabled INTEGER NOT NULL DEFAULT 0 CHECK(story_slot_enabled IN (0,1)),
 story_slot_id TEXT,
 mobile_story_slot_id TEXT,
 home_slot_enabled INTEGER NOT NULL DEFAULT 0 CHECK(home_slot_enabled IN (0,1)),
 home_slot_id TEXT,
 mobile_home_slot_id TEXT,
 topic_slot_enabled INTEGER NOT NULL DEFAULT 0 CHECK(topic_slot_enabled IN (0,1)),
 topic_slot_id TEXT,
 mobile_topic_slot_id TEXT
);
CREATE TABLE staff_tag_months (
 month TEXT NOT NULL,
 locale TEXT NOT NULL,
 surface TEXT NOT NULL CHECK(surface IN ('home','topic','story')),
 responses INTEGER NOT NULL DEFAULT 0,
 slot_responses INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(month,locale,surface)
);
CREATE TABLE public_traffic_months (
 month TEXT NOT NULL,
 locale TEXT NOT NULL,
 surface TEXT NOT NULL CHECK(surface IN ('home','topic','story')),
 responses INTEGER NOT NULL DEFAULT 0,
 slot_responses INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(month,locale,surface)
);
