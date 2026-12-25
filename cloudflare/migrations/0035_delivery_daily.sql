-- One aggregate per day and content language. No visitor, address or story key.
CREATE TABLE IF NOT EXISTS delivery_daily (
    day TEXT NOT NULL, locale TEXT NOT NULL,
    home INTEGER NOT NULL DEFAULT 0 CHECK(home>=0),
    topic INTEGER NOT NULL DEFAULT 0 CHECK(topic>=0),
    subtopic INTEGER NOT NULL DEFAULT 0 CHECK(subtopic>=0),
    story INTEGER NOT NULL DEFAULT 0 CHECK(story>=0),
    PRIMARY KEY(day,locale)
) WITHOUT ROWID;
