CREATE TABLE IF NOT EXISTS search_daily (
 scope TEXT NOT NULL,day TEXT NOT NULL,clicks INTEGER NOT NULL CHECK(clicks>=0),
 impressions INTEGER NOT NULL CHECK(impressions>=0),position REAL,updated_at TEXT NOT NULL,
 PRIMARY KEY(scope,day)
);
