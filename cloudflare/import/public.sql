-- Read-only compatibility view. Only the published revision can provide visible text.
CREATE VIEW stories AS
SELECT substr('00000000000000000000' || c.id,-20) AS id,
       c.public_id, c.author_alias, c.locale, c.status, c.ever_public, c.deleted_at, c.published_at,
       c.public_updated_at, r.title, r.body, r.category_key, st.subtopic_key AS subtopic,
       (SELECT COUNT(*) FROM lv_confession_support_reactions sr WHERE sr.confession_id=c.id AND sr.is_active=1) AS active_supports,
       (SELECT COUNT(DISTINCT cm.author_alias) FROM lv_confession_comments cm
         JOIN lv_confession_comment_revisions cr ON cr.id=cm.public_revision_id AND cr.comment_id=cm.id AND cr.status='approved'
         WHERE cm.confession_id=c.id AND cm.origin<>'ai' AND cm.status='public' AND cm.published_at IS NOT NULL) AS commenters,
       st.content_hash, d.title AS folded_title, d.body AS folded_body,
       CASE WHEN r.id IS NOT NULL THEN 1 ELSE 0 END AS approved
FROM lv_confessions c
LEFT JOIN lv_confession_revisions r ON r.id=c.public_revision_id
    AND r.confession_id=c.id AND r.status='approved' AND r.category_key=c.category_key
LEFT JOIN lv_confession_subtopics st ON st.confession_id=c.id AND st.revision_id=r.id
    AND st.locale=c.locale AND st.category_key=r.category_key
LEFT JOIN lv_confession_search_documents d ON d.confession_id=c.id AND r.id IS NOT NULL
WHERE c.public_id IS NOT NULL;
