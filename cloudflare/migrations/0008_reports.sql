CREATE TABLE reader_report_groups (
 target_type TEXT NOT NULL CHECK(target_type IN ('confession','comment')),
 target_id INTEGER NOT NULL,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 channel TEXT NOT NULL CHECK(channel IN ('community','legal')),
 status TEXT NOT NULL DEFAULT 'pending',
 priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal','urgent','legal')),
 urgent_reason TEXT,
 last_reason_code TEXT NOT NULL,
 report_count INTEGER NOT NULL DEFAULT 0,
 first_reported_at TEXT NOT NULL,
 last_reported_at TEXT NOT NULL,
 review_started_at TEXT NOT NULL,
 lock_version INTEGER NOT NULL DEFAULT 1,
 resolved_by_user_id INTEGER,
 resolution TEXT,
 resolved_at TEXT,
 PRIMARY KEY (target_type,target_id,channel)
);
CREATE INDEX report_queue ON reader_report_groups(channel,status,priority,review_started_at);
CREATE INDEX report_story ON reader_report_groups(story);
CREATE TABLE reader_report_submissions (
 id INTEGER PRIMARY KEY,
 target_type TEXT NOT NULL,
 target_id INTEGER NOT NULL,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 channel TEXT NOT NULL,
 reporter_hash TEXT NOT NULL,
 idempotency_hash TEXT NOT NULL UNIQUE,
 payload_fingerprint TEXT NOT NULL,
 reason_code TEXT NOT NULL,
 encrypted_details BLOB,
 created_at TEXT NOT NULL,
 UNIQUE(reporter_hash,payload_fingerprint),
 FOREIGN KEY(target_type,target_id,channel) REFERENCES reader_report_groups(target_type,target_id,channel) ON DELETE CASCADE
);
CREATE INDEX report_history ON reader_report_submissions(target_type,target_id,channel,created_at);
CREATE INDEX submitted_story ON reader_report_submissions(story);
CREATE TRIGGER group_new_report AFTER INSERT ON reader_report_submissions BEGIN
 INSERT INTO reader_report_groups (target_type,target_id,story,channel,last_reason_code,first_reported_at,last_reported_at,review_started_at)
 VALUES(new.target_type,new.target_id,new.story,new.channel,new.reason_code,new.created_at,new.created_at,new.created_at)
 ON CONFLICT(target_type,target_id,channel) DO NOTHING;
 UPDATE reader_report_groups SET
  urgent_reason=CASE
   WHEN new.channel='legal' THEN NULL
   WHEN new.reason_code='threat' THEN 'threat'
   WHEN status='pending' AND urgent_reason IS NOT NULL THEN urgent_reason
   WHEN new.reason_code='privacy' THEN 'privacy'
   ELSE NULL END,
  priority=CASE
   WHEN new.channel='legal' THEN 'legal'
   WHEN new.reason_code IN ('privacy','threat') OR (status='pending' AND urgent_reason IS NOT NULL) THEN 'urgent'
   ELSE 'normal' END,
  review_started_at=CASE WHEN status='pending' THEN review_started_at ELSE new.created_at END,
  status='pending',report_count=report_count+1,last_reason_code=new.reason_code,
  last_reported_at=new.created_at,lock_version=lock_version+1,
  resolved_by_user_id=NULL,resolution=NULL,resolved_at=NULL
 WHERE target_type=new.target_type AND target_id=new.target_id AND channel=new.channel;
END;
