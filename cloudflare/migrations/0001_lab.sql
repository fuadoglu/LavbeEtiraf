CREATE TABLE stories (
 id INTEGER PRIMARY KEY,
 public_id TEXT NOT NULL UNIQUE, author_alias TEXT,
 locale TEXT NOT NULL, category_key TEXT NOT NULL, subtopic TEXT,
 status TEXT NOT NULL,
 ever_public INTEGER NOT NULL DEFAULT 0,
 approved INTEGER NOT NULL DEFAULT 0,
 published_at TEXT, deleted_at TEXT,
 title TEXT NOT NULL, body TEXT NOT NULL,
 folded_title TEXT NOT NULL, folded_body TEXT NOT NULL,
 content_hash TEXT NOT NULL,
 active_supports INTEGER NOT NULL DEFAULT 0,
 commenters INTEGER NOT NULL DEFAULT 0,
 version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX by_language ON stories(locale,status,approved,published_at DESC,id DESC);
CREATE INDEX by_topic ON stories(locale,category_key,subtopic,status,approved,published_at DESC,id DESC);
CREATE VIRTUAL TABLE terms USING fts5(folded_title, folded_body,content='stories',content_rowid='id',tokenize='trigram case_sensitive 1');
CREATE TRIGGER index_insert AFTER INSERT ON stories BEGIN
 INSERT INTO terms(rowid,folded_title,folded_body) VALUES(new.id,new.folded_title,new.folded_body);
END;
CREATE TRIGGER index_delete AFTER DELETE ON stories BEGIN
 INSERT INTO terms(terms,rowid,folded_title,folded_body) VALUES('delete',old.id,old.folded_title,old.folded_body);
END;
CREATE TRIGGER index_update AFTER UPDATE OF folded_title,folded_body ON stories BEGIN
 INSERT INTO terms(terms,rowid,folded_title,folded_body) VALUES('delete',old.id,old.folded_title,old.folded_body);
 INSERT INTO terms(rowid,folded_title,folded_body) VALUES(new.id,new.folded_title,new.folded_body);
END;
CREATE INDEX category_feed ON stories(locale,category_key,status,approved,published_at DESC,id DESC);
