ALTER TABLE moderation_decisions ADD COLUMN actor_id TEXT;
ALTER TABLE moderation_decisions ADD COLUMN reason_code TEXT;
ALTER TABLE reader_report_groups ADD COLUMN reviewer_id TEXT REFERENCES staff_users(id);
ALTER TABLE reader_appeals ADD COLUMN resolution TEXT CHECK(resolution IN ('uphold','restore','close'));
ALTER TABLE reader_appeals ADD COLUMN reviewed_by_user_id TEXT REFERENCES staff_users(id);
ALTER TABLE reader_appeals ADD COLUMN reviewed_at TEXT;
CREATE TABLE staff_case_commands (
 command TEXT PRIMARY KEY NOT NULL,
 fingerprint TEXT NOT NULL,
 actor TEXT NOT NULL REFERENCES staff_users(id),
 kind TEXT NOT NULL CHECK(kind IN ('report_group','appeal')),
 case_id INTEGER NOT NULL,
 case_version INTEGER NOT NULL,
 target_type TEXT NOT NULL CHECK(target_type IN ('confession','comment')),
 target_id INTEGER NOT NULL,
 target_version INTEGER NOT NULL,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 parent_version INTEGER NOT NULL,
 revision INTEGER NOT NULL,
 decision TEXT NOT NULL,
 reason TEXT NOT NULL CHECK(reason IN ('no_violation','privacy','harassment','threat','spam','explicit','legal','other')),
 created_at TEXT NOT NULL,
 CHECK ((kind='report_group' AND decision IN ('dismiss','hide','close')) OR (kind='appeal' AND decision IN ('uphold','restore','close'))),
 CHECK ((decision='dismiss')=(reason='no_violation')),
 UNIQUE(kind,case_id,case_version)
);
CREATE INDEX staff_case_target ON staff_case_commands(target_type,target_id,target_version);
CREATE TRIGGER report_reopened AFTER UPDATE OF status ON reader_report_groups
 WHEN old.status='resolved' AND new.status='pending'
BEGIN
 UPDATE reader_report_groups SET reviewer_id=NULL,staff_assignee_id=NULL WHERE rowid=new.rowid;
END;
CREATE TRIGGER case_resolution AFTER INSERT ON staff_case_commands BEGIN
 UPDATE reader_report_groups SET status='resolved',staff_assignee_id=NULL,reviewer_id=new.actor,resolved_by_user_id=new.actor,resolved_at=new.created_at,
    resolution=CASE new.decision WHEN 'dismiss' THEN 'dismissed' WHEN 'hide' THEN 'hidden' ELSE 'already_private' END,lock_version=lock_version+1
 WHERE new.kind='report_group' AND status='pending' AND lock_version=new.case_version
    AND (target_type,target_id,channel)=(SELECT target_type,target_id,channel FROM staff_report_keys WHERE id=new.case_id);
 SELECT CASE WHEN new.kind='report_group' AND changes()<>1 THEN RAISE(ABORT,'Report state changed') END;
 UPDATE reader_appeals SET status='resolved',staff_assignee_id=NULL,resolution=new.decision,reviewed_by_user_id=new.actor,
    reviewed_at=new.created_at,lock_version=lock_version+1
 WHERE new.kind='appeal' AND status='pending' AND id=new.case_id AND lock_version=new.case_version;
 SELECT CASE WHEN new.kind='appeal' AND changes()<>1 THEN RAISE(ABORT,'Appeal state changed') END;
END;
CREATE TRIGGER case_visibility AFTER INSERT ON staff_case_commands WHEN new.decision IN ('hide','restore') BEGIN
 INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at,actor_id,reason_code)
 VALUES(new.target_type,new.target_id,new.story,new.decision||CASE new.target_type WHEN 'comment' THEN '_comment' ELSE '' END,new.target_version+1,new.created_at,new.actor,new.reason);
 INSERT INTO staff_audit(actor,action,target) VALUES(new.actor,new.decision||CASE new.target_type WHEN 'comment' THEN '_comment' ELSE '' END,
    CASE new.target_type WHEN 'comment' THEN 'comment:' ELSE '' END||new.target_id);
 UPDATE write_revisions SET status='cancelled'
 WHERE new.target_type='confession' AND new.decision='hide' AND story=new.story AND status='pending';
 UPDATE stories SET status=CASE WHEN new.decision='hide' THEN 'hidden' WHEN public_before_hide=1 THEN 'public' ELSE 'withdrawn' END,
    public_before_hide=(new.decision='hide'),republish_requested_at=NULL,staff_assignee_id=NULL,version=version+1
 WHERE new.target_type='confession' AND id=new.story AND version=new.parent_version;
 SELECT CASE WHEN new.target_type='confession' AND changes()<>1 THEN RAISE(ABORT,'Confession state changed') END;
 UPDATE reader_comments SET status=CASE new.decision WHEN 'hide' THEN 'hidden' ELSE 'public' END,version=version+1,
    body=CASE new.decision WHEN 'restore' THEN coalesce(approved_body,body) ELSE body END,
    approved=CASE new.decision WHEN 'restore' THEN 1 ELSE approved END
 WHERE new.target_type='comment' AND id=new.target_id AND version=new.target_version AND story=new.story;
 SELECT CASE WHEN new.target_type='comment' AND changes()<>1 THEN RAISE(ABORT,'Comment state changed') END;
 UPDATE stories SET version=version+1 WHERE new.target_type='comment' AND id=new.story AND version=new.parent_version;
 SELECT CASE WHEN new.target_type='comment' AND changes()<>1 THEN RAISE(ABORT,'Parent state changed') END;
END;
