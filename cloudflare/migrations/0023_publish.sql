ALTER TABLE stories ADD COLUMN staff_actor TEXT REFERENCES staff_users(id);
ALTER TABLE stories ADD COLUMN publication_key TEXT CHECK(publication_key IS NULL OR length(publication_key)=64);
ALTER TABLE stories ADD COLUMN publication_fingerprint TEXT CHECK(publication_fingerprint IS NULL OR length(publication_fingerprint)=64);
ALTER TABLE stories ADD COLUMN original_subtopic TEXT;
CREATE UNIQUE INDEX unique_publication ON stories(publication_key) WHERE publication_key IS NOT NULL;
CREATE TABLE staff_calendar (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 actor TEXT NOT NULL REFERENCES staff_users(id),
 grant_id INTEGER NOT NULL REFERENCES staff_grants(id),
 submission_hash TEXT NOT NULL UNIQUE CHECK(length(submission_hash)=64),
 fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64),
 locale TEXT NOT NULL,
 category_key TEXT NOT NULL,
 publish_at TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','published','blocked','cancelled')),
 payload TEXT,
 story INTEGER REFERENCES stories(id),
 attempts INTEGER NOT NULL DEFAULT 0,
 CHECK((status='scheduled')=(payload IS NOT NULL)),
 CHECK((status='published')=(story IS NOT NULL))
);
CREATE INDEX calendar_due ON staff_calendar(status,publish_at,id);
CREATE INDEX calendar_grant ON staff_calendar(grant_id,status);
CREATE TRIGGER calendar_block_revoked AFTER UPDATE OF active,revoked_at ON staff_grants
 WHEN new.active=0 OR new.revoked_at IS NOT NULL BEGIN
 INSERT INTO staff_audit(actor,action,target) SELECT coalesce(new.revoked_by,'scheduler'),'calendar_blocked','calendar:'||id FROM staff_calendar WHERE grant_id=new.id AND status='scheduled';
 UPDATE staff_calendar SET status='blocked',payload=NULL WHERE grant_id=new.id AND status='scheduled';
END;
CREATE TRIGGER staff_direct_revision AFTER INSERT ON stories WHEN new.staff_actor IS NOT NULL BEGIN
 SELECT CASE WHEN new.publication_key IS NULL OR new.publication_fingerprint IS NULL OR new.status!='public' OR new.public_revision!=1 OR new.approved!=1 OR new.ever_public!=1 OR new.published_at IS NULL THEN RAISE(ABORT,'Publication invariant') END;
 INSERT INTO write_revisions(story,revision,title,body,author_display_name,category_key,subtopic_key,reviews_open,response_expectation,status,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint)
 VALUES(new.id,1,new.title,new.body,new.author_display_name,new.category_key,new.original_subtopic,new.reviews_open,new.response_expectation,'approved',new.published_at,new.published_at,new.publication_key,new.publication_fingerprint);
 INSERT INTO staff_audit(actor,action,target) VALUES(new.staff_actor,'approve',cast(new.id AS TEXT));
END;
CREATE TRIGGER staff_calendar_finish AFTER UPDATE OF status ON staff_calendar WHEN old.status='scheduled' AND new.status='published' BEGIN
 INSERT INTO staff_audit(actor,action,target) VALUES(new.actor,'calendar_published','calendar:'||new.id);
END;
