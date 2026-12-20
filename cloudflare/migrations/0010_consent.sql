CREATE TABLE reader_uniques (
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 reader_hash TEXT NOT NULL,
 last_seen_at TEXT NOT NULL,
 PRIMARY KEY(story,reader_hash)
);
CREATE INDEX reader_uniques_expiry ON reader_uniques(last_seen_at);
CREATE TRIGGER first_approved_read AFTER INSERT ON reader_uniques BEGIN
 UPDATE stories SET unique_read_count=unique_read_count+1 WHERE id=new.story;
END;
