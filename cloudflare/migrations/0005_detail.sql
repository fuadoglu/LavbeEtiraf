ALTER TABLE stories ADD COLUMN public_updated_at TEXT;
ALTER TABLE stories ADD COLUMN author_display_name TEXT;
ALTER TABLE stories ADD COLUMN unique_read_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stories ADD COLUMN reviews_open INTEGER NOT NULL DEFAULT 1;
ALTER TABLE stories ADD COLUMN response_expectation TEXT;
CREATE INDEX by_support ON stories(locale,category_key,status,approved,active_supports DESC,published_at DESC,id DESC);
CREATE TABLE reader_comments (
 id INTEGER PRIMARY KEY,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 public_id TEXT NOT NULL UNIQUE,
 parent INTEGER REFERENCES reader_comments(id) ON DELETE CASCADE,
 author_alias TEXT NOT NULL,
 origin TEXT NOT NULL DEFAULT 'human',
 status TEXT NOT NULL DEFAULT 'pending',
 approved INTEGER NOT NULL DEFAULT 0,
 body TEXT NOT NULL,
 published_at TEXT,
 response TEXT,
 response_approved INTEGER NOT NULL DEFAULT 0,
 reaction_count INTEGER NOT NULL DEFAULT 0,
 owner_hash TEXT,
 device_hash TEXT,
 recovery_hash TEXT UNIQUE,
 submission_key TEXT UNIQUE,
 withdraw_key TEXT,
 created_at TEXT
);
CREATE INDEX by_discussion ON reader_comments(story,parent,status,approved,published_at,id);
CREATE TABLE reader_continuations (
 id INTEGER PRIMARY KEY,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 status TEXT NOT NULL DEFAULT 'pending',
 approved INTEGER NOT NULL DEFAULT 0,
 body TEXT NOT NULL,
 published_at TEXT
);
CREATE INDEX by_series ON reader_continuations(story,status,approved,published_at,id);
CREATE INDEX by_comment_owner ON reader_comments(owner_hash,created_at DESC);
CREATE INDEX by_comment_device ON reader_comments(device_hash,created_at DESC);
CREATE TABLE reader_comment_reactions (
 comment INTEGER NOT NULL REFERENCES reader_comments(id) ON DELETE CASCADE,
 participant TEXT NOT NULL,
 active INTEGER NOT NULL CHECK(active IN (0,1)),
 PRIMARY KEY(comment,participant)
);
CREATE TABLE reader_reaction_log (
 command TEXT PRIMARY KEY,
 active INTEGER NOT NULL CHECK(active IN (0,1)),
 comment INTEGER NOT NULL REFERENCES reader_comments(id) ON DELETE CASCADE,
 participant TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE TRIGGER reader_apply_reaction AFTER INSERT ON reader_reaction_log BEGIN
 UPDATE reader_comments SET reaction_count=MAX(0,reaction_count+new.active-COALESCE((SELECT active FROM reader_comment_reactions WHERE comment=new.comment AND participant=new.participant),0)) WHERE id=new.comment;
 INSERT INTO reader_comment_reactions(comment,participant,active) VALUES(new.comment,new.participant,new.active)
 ON CONFLICT(comment,participant) DO UPDATE SET active=excluded.active;
END;
