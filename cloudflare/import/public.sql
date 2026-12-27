-- Read-only compatibility view. Only the published revision can provide visible text.
CREATE VIEW stories AS
SELECT substr('00000000000000000000' || c.id,-20) AS id,
       c.origin, NULL AS staff_actor, c.public_id, c.author_alias, c.locale, c.status, c.ever_public, c.deleted_at, c.published_at,
       c.public_updated_at, c.public_revision_id AS public_revision, c.unique_read_count, c.reviews_open, r.author_display_name, r.response_expectation, r.title, r.body, r.category_key, st.subtopic_key AS subtopic,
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
CREATE VIEW ownership AS
SELECT substr('00000000000000000000' || confession_id,-20) AS story
FROM lv_confession_ownerships;
CREATE VIEW write_revisions AS
SELECT substr('00000000000000000000' || r.confession_id,-20) AS story,
       r.id AS revision, r.status, r.title, r.body, r.author_display_name
FROM lv_confession_revisions r WHERE r.status='approved';
CREATE VIEW support AS
SELECT substr('00000000000000000000' || confession_id,-20) AS story,
       NULL AS device_hash, is_active AS active, updated_at AS changed_at
FROM lv_confession_support_reactions;
CREATE VIEW reader_comments AS
SELECT substr('00000000000000000000' || c.id,-20) AS id,
       substr('00000000000000000000' || c.confession_id,-20) AS story,
       substr('00000000000000000000' || c.parent_comment_id,-20) AS parent,
       c.public_id, c.status, c.author_alias, c.origin, c.published_at, c.reaction_count,
       r.body, CASE WHEN r.id IS NULL THEN 0 ELSE 1 END AS approved,
       answer.body AS response, CASE WHEN answer.id IS NULL THEN 0 ELSE 1 END AS response_approved,
       NULL AS owner_hash, NULL AS device_hash, NULL AS legacy_owner, NULL AS owner_cookie_hash, NULL AS recovery_hash, NULL AS submission_key, NULL AS withdraw_key, c.created_at
FROM lv_confession_comments c
LEFT JOIN lv_confession_comment_revisions r ON r.id=c.public_revision_id AND r.comment_id=c.id AND r.status='approved'
LEFT JOIN lv_comment_responses a ON a.comment_id=c.id AND a.status='public'
LEFT JOIN lv_comment_response_revisions answer ON answer.id=a.public_revision_id AND answer.response_id=a.id AND answer.status='approved';
CREATE VIEW reader_continuations AS
SELECT substr('00000000000000000000' || c.id,-20) AS id,
       substr('00000000000000000000' || c.confession_id,-20) AS story, c.status, c.published_at,
       r.body, CASE WHEN r.id IS NULL THEN 0 ELSE 1 END AS approved
FROM lv_confession_continuations c
LEFT JOIN lv_confession_continuation_revisions r ON r.id=c.public_revision_id AND r.continuation_id=c.id AND r.status='approved';
CREATE VIEW reader_comment_reactions AS
SELECT substr('00000000000000000000' || comment_id,-20) AS comment, NULL AS participant, is_active AS active
FROM lv_confession_comment_reactions;

CREATE VIEW reader_participants AS
SELECT NULL AS session_hash, NULL AS seed, NULL AS previous WHERE 0;
