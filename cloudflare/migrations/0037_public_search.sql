-- Rebuild only the derived index. A contentless table supports safe DELETE
-- by rowid even when a story was not indexed. Keep the trigram tokenizer.
DROP TRIGGER index_insert;
DROP TRIGGER index_delete;
DROP TRIGGER index_update;
DROP TABLE terms;
CREATE VIRTUAL TABLE terms USING fts5(
 folded_title, folded_body, content='', contentless_delete=1, tokenize='trigram case_sensitive 1'
);
CREATE VIEW searchable_stories AS
 -- Match approvedEdition. Check the clock at query time so a future
 -- publication can mature without requiring a second write.
 SELECT s.id, s.folded_title, s.folded_body FROM stories s
 WHERE s.status='public' AND s.approved=1 AND s.deleted_at IS NULL
 AND s.published_at IS NOT NULL
 AND CASE WHEN s.public_revision IS NULL THEN
   s.ever_public=1 AND NOT EXISTS (
    SELECT 1 FROM write_revisions draft WHERE draft.story=s.id
    AND (draft.status='approved' OR (draft.title=s.title AND draft.body=s.body))
   )
 ELSE EXISTS (
    SELECT 1 FROM write_revisions edition
    WHERE edition.story=s.id AND edition.revision=s.public_revision
    AND edition.status='approved' AND edition.title=s.title AND edition.body=s.body
    AND (s.author_display_name IS NULL OR edition.author_display_name=s.author_display_name)
 ) END;
CREATE TRIGGER refresh_search INSTEAD OF INSERT ON searchable_stories BEGIN
 DELETE FROM terms WHERE rowid=new.id;
 INSERT INTO terms(rowid,folded_title,folded_body)
 SELECT id,folded_title,folded_body FROM searchable_stories WHERE id=new.id;
END;
CREATE TRIGGER index_insert AFTER INSERT ON stories BEGIN
 INSERT INTO searchable_stories(id) VALUES(new.id);
END;
CREATE TRIGGER index_delete AFTER DELETE ON stories BEGIN
 DELETE FROM terms WHERE rowid=old.id;
END;
CREATE TRIGGER index_update AFTER UPDATE OF id,status,approved,deleted_at,published_at,
 ever_public,public_revision,title,body,author_display_name,folded_title,folded_body ON stories BEGIN
 DELETE FROM terms WHERE rowid=old.id AND old.id<>new.id;
 INSERT INTO searchable_stories(id) VALUES(new.id);
END;
CREATE TRIGGER index_revision_insert AFTER INSERT ON write_revisions BEGIN
 INSERT INTO searchable_stories(id) VALUES(new.story);
END;
CREATE TRIGGER index_revision_delete AFTER DELETE ON write_revisions BEGIN
 INSERT INTO searchable_stories(id) VALUES(old.story);
END;
CREATE TRIGGER index_revision_update AFTER UPDATE OF story,revision,status,title,body,author_display_name
 ON write_revisions BEGIN
 INSERT INTO searchable_stories(id) SELECT old.story WHERE old.story<>new.story;
 INSERT INTO searchable_stories(id) VALUES(new.story);
END;
INSERT INTO terms(rowid,folded_title,folded_body)
 SELECT id,folded_title,folded_body FROM searchable_stories;
