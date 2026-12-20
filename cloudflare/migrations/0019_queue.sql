ALTER TABLE stories ADD COLUMN staff_assignee_id TEXT REFERENCES staff_users(id) ON DELETE SET NULL;
ALTER TABLE reader_report_groups ADD COLUMN staff_assignee_id TEXT REFERENCES staff_users(id) ON DELETE SET NULL;
ALTER TABLE reader_appeals ADD COLUMN staff_assignee_id TEXT REFERENCES staff_users(id) ON DELETE SET NULL;
CREATE INDEX queue_story_assignee ON stories(staff_assignee_id,locale,status);
CREATE INDEX queue_report_assignee ON reader_report_groups(staff_assignee_id,status,story);
CREATE INDEX queue_appeal_assignee ON reader_appeals(staff_assignee_id,status,story);
CREATE INDEX queue_pending_revision ON write_revisions(submitted_at,story,revision) WHERE status='pending';
CREATE INDEX queue_pending_comments ON reader_comments(status,story,created_at) WHERE status IN ('unpublished','pending');
CREATE INDEX queue_pending_continuations ON reader_continuations(status,story,submitted_at) WHERE status IN ('unpublished','pending');
CREATE INDEX queue_pending_responses ON reader_response_revisions(comment,submitted_at) WHERE status='pending';
CREATE TABLE staff_report_keys (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 target_type TEXT NOT NULL,
 target_id INTEGER NOT NULL,
 channel TEXT NOT NULL,
 UNIQUE(target_type,target_id,channel),
 FOREIGN KEY(target_type,target_id,channel) REFERENCES reader_report_groups(target_type,target_id,channel) ON DELETE CASCADE
);
INSERT INTO staff_report_keys(target_type,target_id,channel)
 SELECT target_type,target_id,channel FROM reader_report_groups ORDER BY first_reported_at,target_type,target_id,channel;
CREATE TRIGGER staff_report_created AFTER INSERT ON reader_report_groups BEGIN
 INSERT INTO staff_report_keys(target_type,target_id,channel) VALUES(new.target_type,new.target_id,new.channel);
END;
CREATE TABLE staff_lookups (
 lookup_hash TEXT PRIMARY KEY NOT NULL CHECK(length(lookup_hash)=64),
 session_hash TEXT NOT NULL REFERENCES staff_sessions(hash) ON DELETE CASCADE ON UPDATE CASCADE,
 ciphertext BLOB NOT NULL,
 iv BLOB NOT NULL CHECK(length(iv)=12),
 expires INTEGER NOT NULL
);
CREATE INDEX staff_lookup_expiration ON staff_lookups(expires);
CREATE INDEX staff_lookup_session ON staff_lookups(session_hash);
