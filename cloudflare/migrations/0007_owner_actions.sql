ALTER TABLE stories ADD COLUMN republish_requested_at TEXT;
CREATE TABLE owner_actions (
 command TEXT PRIMARY KEY,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 action TEXT NOT NULL CHECK(action IN ('withdraw','republish','reviews_close','reviews_open')),
 expected INTEGER NOT NULL,
 occurred_at TEXT NOT NULL
);
CREATE INDEX owner_history ON owner_actions(story,occurred_at);
CREATE TRIGGER owner_withdraw AFTER INSERT ON owner_actions WHEN new.action='withdraw' BEGIN
 UPDATE write_revisions SET status='cancelled' WHERE story=new.story AND status='pending';
 UPDATE stories SET status='withdrawn',republish_requested_at=NULL,version=version+1 WHERE id=new.story;
END;
CREATE TRIGGER owner_republish AFTER INSERT ON owner_actions WHEN new.action='republish' BEGIN
 INSERT INTO write_revisions(story,revision,title,body,author_display_name,category_key,subtopic_key,reviews_open,response_expectation,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint)
 SELECT id,COALESCE((SELECT MAX(revision) FROM write_revisions WHERE story=new.story),0)+1,title,body,author_display_name,category_key,subtopic,reviews_open,response_expectation,new.occurred_at,(SELECT age_confirmed_at FROM write_revisions WHERE story=new.story ORDER BY revision LIMIT 1),new.command,new.command FROM stories WHERE id=new.story;
 UPDATE stories SET republish_requested_at=new.occurred_at,version=version+1 WHERE id=new.story;
END;
CREATE TRIGGER owner_reviews AFTER INSERT ON owner_actions WHEN new.action IN ('reviews_open','reviews_close') BEGIN
 UPDATE stories SET reviews_open=(new.action='reviews_open'),version=version+1 WHERE id=new.story;
END;
