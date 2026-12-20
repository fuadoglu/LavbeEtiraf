DROP TRIGGER immutable_write_content;
CREATE TRIGGER immutable_write_content BEFORE UPDATE OF story,revision,title,body,author_display_name,category_key,subtopic_key,reviews_open,response_expectation,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint ON write_revisions
WHEN NOT (
 old.status='rejected' AND new.status='rejected' AND new.title='…' AND new.body='…' AND new.author_display_name IS NULL AND new.moderator_message IS NULL
 AND (new.story,new.revision,new.category_key,new.subtopic_key,new.reviews_open,new.response_expectation,new.submitted_at,new.age_confirmed_at,new.submission_key_hash,new.payload_fingerprint)
 IS (old.story,old.revision,old.category_key,old.subtopic_key,old.reviews_open,old.response_expectation,old.submitted_at,old.age_confirmed_at,old.submission_key_hash,old.payload_fingerprint)
 AND EXISTS (SELECT 1 FROM stories s WHERE s.id=old.story AND s.public_revision IS NOT old.revision)
 AND EXISTS (SELECT 1 FROM staff_story_commands c WHERE c.story=old.story AND c.revision=old.revision AND c.decision='reject')
 AND NOT EXISTS (SELECT 1 FROM retention_hold h WHERE h.story=old.story AND h.held=1)
 AND NOT EXISTS (SELECT 1 FROM reader_report_groups g WHERE g.story=old.story AND g.status='pending')
 AND NOT EXISTS (SELECT 1 FROM reader_appeals a WHERE a.story=old.story AND a.status='pending')
) BEGIN
 SELECT RAISE(ABORT, 'A new revision is required');
END;
