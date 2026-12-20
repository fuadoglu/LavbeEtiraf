CREATE INDEX sitemap_visible ON stories(locale,id) WHERE status='public' AND approved=1 AND deleted_at IS NULL;
