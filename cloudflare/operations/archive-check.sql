SELECT s.public_id AS id, s.public_revision, s.visibility_version, s.subtopic_version
FROM stories AS s CROSS JOIN searchable_stories AS v ON v.id = s.id
WHERE s.published_at <= ?1
ORDER BY s.public_id
