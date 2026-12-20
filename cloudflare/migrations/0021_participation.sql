ALTER TABLE reader_comments ADD COLUMN approved_body TEXT;
ALTER TABLE reader_comments ADD COLUMN response_snapshot TEXT;
ALTER TABLE reader_comments ADD COLUMN response_version INTEGER NOT NULL DEFAULT 1 CHECK(response_version>0);
ALTER TABLE reader_continuations ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK(version>0);
ALTER TABLE reader_continuations ADD COLUMN approved_body TEXT;
ALTER TABLE reader_response_revisions ADD COLUMN published_at TEXT;
CREATE TABLE staff_participation_commands (
 command TEXT PRIMARY KEY NOT NULL,
 fingerprint TEXT NOT NULL,
 nonce TEXT NOT NULL UNIQUE,
 actor TEXT NOT NULL REFERENCES staff_users(id),
 story INTEGER NOT NULL REFERENCES stories(id),
 kind TEXT NOT NULL CHECK(kind IN ('comment','continuation','response')),
 target_id INTEGER NOT NULL,
 revision INTEGER NOT NULL,
 expected INTEGER NOT NULL,
 parent_expected INTEGER NOT NULL,
 decision TEXT NOT NULL CHECK(decision IN ('approve','reject','hide','restore')),
 reason TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(kind,target_id,expected)
);
CREATE INDEX participant_comment_public ON reader_comments(status,published_at DESC,id DESC);
CREATE INDEX participant_continuation_public ON reader_continuations(status,published_at DESC,id DESC);
CREATE INDEX participant_response_public ON reader_response_revisions(status,published_at DESC,id DESC);
CREATE INDEX participant_snapshot_replies ON reader_comments(id) WHERE response_approved=1 OR response_snapshot IS NOT NULL;
CREATE TRIGGER staff_comment_hide AFTER UPDATE OF status ON reader_comments
WHEN new.status='hidden' AND old.status='public' AND old.approved=1 AND new.approved=1 BEGIN
 UPDATE reader_response_revisions SET status='hidden'
 WHERE status='approved' AND comment IN (
   SELECT id FROM reader_comments WHERE story=new.story AND (id=new.id OR parent=new.id)
 );
 UPDATE reader_comments SET approved_body=CASE WHEN id=new.id THEN old.body ELSE body END,
   body='',approved=0,response_snapshot=CASE WHEN response_approved=1 THEN response ELSE response_snapshot END,
   response_version=response_version+response_approved,response=NULL,response_approved=0
 WHERE story=new.story AND (id=new.id OR (parent=new.id AND status='public'));
 UPDATE reader_comments SET status=CASE WHEN status='public' THEN 'hidden' ELSE 'rejected' END,
   body='',approved=0,version=version+1
 WHERE story=new.story AND parent=new.id AND status IN ('public','pending','unpublished');
 UPDATE stories SET commenters=(SELECT count(DISTINCT author_alias) FROM reader_comments
   WHERE story=new.story AND status='public' AND approved=1 AND origin!='ai' AND published_at IS NOT NULL)
 WHERE id=new.story;
END;
CREATE TRIGGER staff_comment_visible AFTER UPDATE OF status ON reader_comments
WHEN new.status='public' AND old.status!='public' AND new.approved=1 BEGIN
 UPDATE stories SET commenters=(SELECT count(DISTINCT author_alias) FROM reader_comments
   WHERE story=new.story AND status='public' AND approved=1 AND origin!='ai' AND published_at IS NOT NULL)
 WHERE id=new.story;
END;
CREATE TRIGGER staff_forget_withdrawn_comment AFTER UPDATE OF status ON reader_comments
WHEN new.status='withdrawn' AND old.status!='withdrawn' BEGIN
 UPDATE reader_comments SET approved_body=NULL,response_snapshot=NULL WHERE story=new.story AND (id=new.id OR parent=new.id);
END;
CREATE VIEW staff_participation_items(kind,id,revision,version,story,parent,status,submitted,published,byline,body) AS
 SELECT 'comment',m.id,m.id,m.version,m.story,m.parent,
   CASE m.status WHEN 'unpublished' THEN 'pending' ELSE m.status END,
   m.created_at,m.published_at,m.author_alias,COALESCE(m.approved_body,m.body)
 FROM reader_comments m
 WHERE (m.status IN ('pending','unpublished') AND m.approved=0)
    OR (m.status='public' AND m.approved=1)
    OR (m.status='hidden' AND (NULLIF(m.approved_body,'') IS NOT NULL OR (m.approved=1 AND m.body<>'')))
 UNION ALL
 SELECT 'continuation',n.id,n.id,n.version,n.story,NULL,
   CASE n.status WHEN 'unpublished' THEN 'pending' ELSE n.status END,
   n.submitted_at,n.published_at,NULL,COALESCE(n.approved_body,n.body)
 FROM reader_continuations n
 WHERE (n.status IN ('pending','unpublished') AND n.approved=0)
    OR (n.status='public' AND n.approved=1)
    OR (n.status='hidden' AND (NULLIF(n.approved_body,'') IS NOT NULL OR (n.approved=1 AND n.body<>'')))
 UNION ALL
 SELECT 'response',m.id,r.id,m.response_version,m.story,m.id,
   CASE r.status WHEN 'approved' THEN 'public' ELSE r.status END,
   r.submitted_at,COALESCE(r.published_at,m.published_at),NULL,r.body
 FROM reader_response_revisions r JOIN reader_comments m ON m.id=r.comment
 WHERE r.status IN ('approved','hidden','pending') AND r.revision=(
    SELECT MAX(q.revision) FROM reader_response_revisions q WHERE q.comment=m.id
 )
 UNION ALL
 SELECT 'response',m.id,m.id,m.response_version,m.story,m.id,
   CASE WHEN m.response_approved=1 THEN 'public' ELSE 'hidden' END,
   m.published_at,m.published_at,NULL,COALESCE(m.response_snapshot,m.response)
 FROM reader_comments m
 WHERE (m.response_approved=1 OR m.response_snapshot IS NOT NULL)
    AND COALESCE(m.response_snapshot,m.response) IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM reader_response_revisions r WHERE r.comment=m.id AND r.status IN ('approved','hidden','pending'));
