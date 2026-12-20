CREATE TRIGGER reader_withdraw_thread AFTER UPDATE OF status ON reader_comments
WHEN new.status='withdrawn' AND old.status<>'withdrawn'
BEGIN
 UPDATE reader_comments SET body='',response=NULL,response_approved=0,version=version+1
 WHERE id=new.id;
 UPDATE reader_comments SET status=CASE WHEN status='public' THEN 'hidden' ELSE 'rejected' END,
  body='',response=NULL,response_approved=0,approved=0,version=version+1
 WHERE story=new.story AND parent=new.id AND status IN ('public','pending','unpublished');
 UPDATE reader_response_revisions SET status=CASE WHEN status='approved' THEN 'hidden' ELSE 'cancelled' END
 WHERE comment IN (SELECT id FROM reader_comments WHERE story=new.story AND (id=new.id OR parent=new.id))
  AND status IN ('approved','pending');
 UPDATE stories SET version=version+1,
  commenters=(SELECT count(DISTINCT author_alias) FROM reader_comments WHERE story=new.story AND status='public' AND approved=1 AND origin!='ai' AND published_at IS NOT NULL)
 WHERE id=new.story AND old.status='public' AND old.approved=1;
END;
CREATE INDEX reaction_sessions ON reader_comment_reactions(participant);
CREATE INDEX reaction_log_sessions ON reader_reaction_log(participant);
CREATE TABLE reader_participants (
 session_hash TEXT PRIMARY KEY NOT NULL,
 seed TEXT NOT NULL,
 previous TEXT NOT NULL
);
CREATE INDEX reader_original_session ON reader_participants(seed);
CREATE INDEX reader_previous_session ON reader_participants(previous);
CREATE TABLE session_rotations (
 old TEXT PRIMARY KEY NOT NULL,
 hash TEXT NOT NULL UNIQUE,
 CHECK(length(old)=64 AND length(hash)=64 AND old<>hash)
);
CREATE TRIGGER reader_rotate AFTER INSERT ON session_rotations BEGIN
 INSERT INTO reader_participants(session_hash,seed,previous)
 VALUES(new.hash,COALESCE((SELECT seed FROM reader_participants WHERE session_hash=new.old),new.old),new.old);
 DELETE FROM reader_participants WHERE session_hash=new.old;
 UPDATE ownership SET session_hash=new.hash WHERE legacy_owner IS NULL AND session_hash=new.old;
 UPDATE reader_comments SET owner_hash=new.hash WHERE legacy_owner IS NULL AND owner_hash=new.old;
 UPDATE support SET device_hash=new.hash WHERE device_hash=new.old;
 UPDATE support_requests SET device_hash=new.hash WHERE device_hash=new.old;
 UPDATE reader_comment_reactions SET participant=new.hash WHERE participant=new.old;
 UPDATE reader_reaction_log SET participant=new.hash WHERE participant=new.old;
 DELETE FROM transfer_proofs WHERE session_hash=new.old;
 DELETE FROM session_rotations WHERE old=new.old;
END;
