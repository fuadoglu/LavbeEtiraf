ALTER TABLE reader_comments ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK(version>0);
CREATE TABLE moderation_decisions (
 id INTEGER PRIMARY KEY,
 target_type TEXT NOT NULL CHECK(target_type IN ('confession','comment')),
 target_id INTEGER NOT NULL,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 decision TEXT NOT NULL,
 resulting_lock_version INTEGER NOT NULL CHECK(resulting_lock_version>0),
 created_at TEXT NOT NULL,
 CHECK((target_type='confession' AND story=target_id AND decision IN ('hide','restore'))
    OR (target_type='comment' AND decision IN ('hide_comment','restore_comment'))),
 UNIQUE(target_type,target_id,resulting_lock_version),
 UNIQUE(id,target_type,target_id,story)
);
CREATE INDEX latest_visibility_decision ON moderation_decisions(target_type,target_id,id DESC);
CREATE TABLE reader_appeals (
 id INTEGER PRIMARY KEY,
 target_type TEXT NOT NULL,
 target_id INTEGER NOT NULL,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 hide_audit_id INTEGER NOT NULL UNIQUE,
 owner_hash TEXT NOT NULL,
 idempotency_hash TEXT NOT NULL UNIQUE,
 payload_fingerprint TEXT NOT NULL,
 encrypted_details BLOB NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','resolved')),
 lock_version INTEGER NOT NULL DEFAULT 1 CHECK(lock_version>0),
 created_at TEXT NOT NULL,
 FOREIGN KEY(hide_audit_id,target_type,target_id,story)
    REFERENCES moderation_decisions(id,target_type,target_id,story)
);
CREATE INDEX appeal_queue_status_time ON reader_appeals(status,created_at);
CREATE INDEX appeal_parent_status ON reader_appeals(story,status);
