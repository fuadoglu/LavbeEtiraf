CREATE INDEX IF NOT EXISTS discover_subtopics ON stories(locale,category_key,subtopic,content_hash,published_at)
WHERE subtopic IS NOT NULL AND status='public' AND approved=1 AND deleted_at IS NULL;
