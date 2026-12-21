CREATE INDEX IF NOT EXISTS discover_locale_id ON stories(locale,id)
WHERE status='public' AND approved=1 AND deleted_at IS NULL;
