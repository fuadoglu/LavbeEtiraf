ALTER TABLE reader_continuations ADD COLUMN command TEXT;
ALTER TABLE reader_continuations ADD COLUMN submitted_at TEXT;
CREATE UNIQUE INDEX continuation_command ON reader_continuations(command) WHERE command IS NOT NULL;
CREATE TABLE reader_response_revisions (
 id INTEGER PRIMARY KEY,
 comment INTEGER NOT NULL REFERENCES reader_comments(id) ON DELETE CASCADE,
 command TEXT NOT NULL UNIQUE,
 revision INTEGER NOT NULL CHECK(revision>0),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','cancelled','rejected','hidden')),
 body TEXT NOT NULL CHECK(length(body)>0),
 submitted_at TEXT NOT NULL,
 UNIQUE(comment,revision)
);
CREATE INDEX reader_response_state ON reader_response_revisions(comment,status);
CREATE TRIGGER reader_response_created AFTER INSERT ON reader_response_revisions BEGIN
 UPDATE reader_response_revisions SET status='cancelled' WHERE comment=new.comment AND id<>new.id AND status='pending';
 UPDATE stories SET version=version+1 WHERE id=(SELECT story FROM reader_comments WHERE id=new.comment);
END;
CREATE TRIGGER reader_continuation_created AFTER INSERT ON reader_continuations WHEN new.command IS NOT NULL BEGIN
 UPDATE stories SET version=version+1 WHERE id=new.story;
END;
