CREATE UNIQUE INDEX unique_story_alias ON stories(author_alias) WHERE author_alias IS NOT NULL;
CREATE TABLE write_revisions (
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL CHECK(revision > 0),
 title TEXT NOT NULL CHECK(length(title)>0),
 body TEXT NOT NULL CHECK(length(body)>0),
 author_display_name TEXT,
 category_key TEXT,
 subtopic_key TEXT,
 reviews_open INTEGER NOT NULL CHECK(reviews_open IN (0,1)),
 response_expectation TEXT CHECK(response_expectation IN ('share','similar','advice')),
 status TEXT NOT NULL DEFAULT 'pending',
 submitted_at TEXT NOT NULL,
 age_confirmed_at TEXT CHECK(age_confirmed_at IS NULL OR length(trim(age_confirmed_at))>0),
 submission_key_hash TEXT NOT NULL UNIQUE,
 payload_fingerprint TEXT NOT NULL,
 PRIMARY KEY(story,revision)
);
CREATE TRIGGER initial_write_age BEFORE INSERT ON write_revisions
 WHEN NEW.revision=1 AND NEW.age_confirmed_at IS NULL AND EXISTS (
    SELECT 1 FROM stories WHERE id=NEW.story AND status='unpublished' AND ever_public=0
 ) BEGIN
 SELECT RAISE(ABORT, 'Age confirmation required');
END;
CREATE TRIGGER immutable_write_content BEFORE UPDATE OF story,revision,title,body,author_display_name,category_key,subtopic_key,reviews_open,response_expectation,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint ON write_revisions BEGIN
 SELECT RAISE(ABORT, 'A new revision is required');
END;
CREATE TABLE write_form_flash (
 token_hash TEXT PRIMARY KEY,
 ciphertext BLOB NOT NULL,
 nonce BLOB NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX write_flash_expiration ON write_form_flash(expires_at);
