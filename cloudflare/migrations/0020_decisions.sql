ALTER TABLE stories ADD COLUMN public_revision INTEGER;
ALTER TABLE stories ADD COLUMN public_before_hide INTEGER NOT NULL DEFAULT 0 CHECK(public_before_hide IN (0,1));
ALTER TABLE stories ADD COLUMN ad_decision TEXT NOT NULL DEFAULT 'pending' CHECK(ad_decision IN ('pending','approved','rejected'));
ALTER TABLE stories ADD COLUMN subtopic_override TEXT;
ALTER TABLE stories ADD COLUMN subtopic_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE write_revisions ADD COLUMN moderator_message TEXT;
CREATE TABLE staff_story_commands (
 command TEXT PRIMARY KEY NOT NULL,
 fingerprint TEXT NOT NULL,
 nonce TEXT UNIQUE NOT NULL,
 actor TEXT NOT NULL REFERENCES staff_users(id),
 story INTEGER NOT NULL REFERENCES stories(id),
 revision INTEGER NOT NULL,
 source_locale TEXT NOT NULL,
 destination_locale TEXT NOT NULL,
 expected INTEGER NOT NULL,
 decision TEXT NOT NULL CHECK(decision IN ('approve','request_changes','reject','hide','restore','terminal_delete')),
 reason TEXT NOT NULL,
 previous_state TEXT NOT NULL,
 result_state TEXT NOT NULL,
 internal_note_hash TEXT,
 author_message_hash TEXT,
 created_at TEXT NOT NULL,
 UNIQUE(story,expected)
);
CREATE TRIGGER staff_ad_recheck AFTER UPDATE OF version ON stories WHEN new.version<>old.version AND new.ad_decision<>'pending' BEGIN
 UPDATE stories SET ad_decision='pending' WHERE id=new.id;
END;
CREATE TRIGGER staff_story_visibility AFTER UPDATE OF status,public_revision ON stories
WHEN (new.status IN ('hidden','deleted') AND old.status<>new.status)
 OR (new.status='public' AND old.status='public' AND new.public_revision IS NOT old.public_revision)
BEGIN
 INSERT INTO effects(kind,event_key,story) VALUES(CASE new.status WHEN 'deleted' THEN 'terminal_delete' WHEN 'hidden' THEN 'hide' ELSE 'public' END,new.public_id||':'||new.version,new.id);
END;
CREATE TRIGGER staff_story_erasure AFTER UPDATE OF status ON stories WHEN new.status='deleted' AND old.status!='deleted' BEGIN
 DELETE FROM ownership WHERE story=new.id;
 DELETE FROM reader_uniques WHERE story=new.id;
 DELETE FROM write_revisions WHERE story=new.id;
END;
