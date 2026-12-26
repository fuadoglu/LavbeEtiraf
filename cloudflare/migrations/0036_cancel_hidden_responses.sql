-- Repair only pending responses whose comment is still hidden.
UPDATE reader_response_revisions SET status='cancelled'
WHERE status='pending' AND EXISTS (
 SELECT 1 FROM reader_comments WHERE id=reader_response_revisions.comment AND status='hidden'
);
CREATE TRIGGER staff_cancel_hidden_responses AFTER UPDATE OF status ON reader_comments
WHEN new.status='hidden' AND old.status='public' AND old.approved=1 AND new.approved=1 BEGIN
 UPDATE reader_response_revisions SET status='cancelled'
 WHERE status='pending' AND comment IN (
   SELECT id FROM reader_comments WHERE story=new.story AND (id=new.id OR parent=new.id)
 );
END;
