SELECT COUNT(CASE WHEN c.kind = 'report' THEN 1 END) AS reports,
       COUNT(CASE WHEN c.kind = 'appeal' THEN 1 END) AS appeals
FROM (
    SELECT 'report' AS kind, confession_id AS parent_id, target_type, target_id
    FROM report_groups WHERE status = 'pending'
    UNION ALL
    SELECT 'appeal' AS kind, confession_id AS parent_id, target_type, target_id
    FROM moderation_appeals WHERE status = 'pending'
) c
JOIN confessions s ON s.id = c.parent_id
LEFT JOIN confession_comments m ON c.target_type = 'comment' AND m.id = c.target_id AND m.confession_id = s.id
WHERE s.deleted_at IS NOT NULL OR s.status = 'deleted'
   OR (c.target_type = 'comment' AND (m.id IS NULL OR m.status IN ('deleted', 'withdrawn')));
