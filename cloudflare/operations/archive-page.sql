SELECT s.public_id AS id, s.public_revision, s.visibility_version, s.subtopic_version, lower(s.locale) AS locale, s.category_key AS category,
       s.subtopic, s.title, s.body
FROM stories AS s CROSS JOIN searchable_stories AS v ON v.id = s.id
WHERE s.public_id > ?1 AND s.published_at <= ?2
ORDER BY s.public_id LIMIT 100
