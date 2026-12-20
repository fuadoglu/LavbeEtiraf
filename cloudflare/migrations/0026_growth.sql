ALTER TABLE stories ADD COLUMN visibility_version INTEGER NOT NULL DEFAULT 1 CHECK(visibility_version>=0);
CREATE TRIGGER growth_before_publication AFTER INSERT ON stories WHEN new.status='unpublished' AND new.ever_public=0 BEGIN
 UPDATE stories SET visibility_version=0 WHERE id=new.id;
END;
CREATE TRIGGER growth_publication AFTER UPDATE OF status,reviews_open,public_id,public_revision,approved,locale,category_key,published_at,deleted_at,title,body,content_hash ON stories
WHEN (new.status='public' OR old.status='public' OR old.ever_public=1) AND
 (new.status IS NOT old.status OR new.reviews_open IS NOT old.reviews_open OR new.public_id IS NOT old.public_id OR new.public_revision IS NOT old.public_revision
 OR new.approved IS NOT old.approved OR new.locale IS NOT old.locale OR new.category_key IS NOT old.category_key
 OR new.published_at IS NOT old.published_at OR new.deleted_at IS NOT old.deleted_at OR new.title IS NOT old.title
 OR new.body IS NOT old.body OR new.content_hash IS NOT old.content_hash)
BEGIN
 UPDATE stories SET visibility_version=old.visibility_version+1 WHERE id=new.id;
END;
CREATE TRIGGER growth_participation AFTER INSERT ON staff_participation_commands WHEN new.decision IN ('approve','hide','restore') BEGIN
 UPDATE stories SET visibility_version=visibility_version+1 WHERE id=new.story;
END;
CREATE TRIGGER growth_comment_case AFTER INSERT ON staff_case_commands WHEN new.target_type='comment' AND new.decision IN ('hide','restore') BEGIN
 UPDATE stories SET visibility_version=visibility_version+1 WHERE id=new.story;
END;
CREATE TRIGGER growth_comment_withdraw AFTER UPDATE OF status ON reader_comments WHEN old.status='public' AND new.status='withdrawn' BEGIN
 UPDATE stories SET visibility_version=visibility_version+1 WHERE id=new.story;
END;
CREATE TABLE staff_growth_previews (
 token_hash TEXT PRIMARY KEY NOT NULL,
 session_hash TEXT NOT NULL REFERENCES staff_sessions(hash) ON DELETE CASCADE ON UPDATE CASCADE,
 ciphertext BLOB NOT NULL,
 iv BLOB NOT NULL CHECK(length(iv)=12),
 expires INTEGER NOT NULL
);
CREATE INDEX growth_preview_expiry ON staff_growth_previews(expires);
CREATE INDEX growth_preview_session ON staff_growth_previews(session_hash);
CREATE TABLE growth_observations (
 site_key TEXT NOT NULL,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 visibility_version INTEGER NOT NULL,
 public_revision_id INTEGER NOT NULL,
 engine TEXT NOT NULL CHECK(engine IN ('google','bing','yandex','naver','yahoo_japan','duckduckgo')),
 source TEXT NOT NULL CHECK(source IN ('operator','api')),
 signal TEXT NOT NULL CHECK(signal IN ('indexed','excluded','crawled','observed','clicks','unknown')),
 observed_at TEXT NOT NULL,
 value INTEGER CHECK(value IS NULL OR (value>0 AND signal IN ('observed','clicks'))),
 created_at TEXT NOT NULL,
 CHECK((source='operator' AND signal<>'unknown')
       OR (source='api' AND ((engine='bing' AND signal='crawled')
         OR (engine='google' AND signal IN ('crawled','indexed','excluded','unknown'))
         OR (engine='yandex' AND signal IN ('crawled','indexed','excluded')))))
);
CREATE UNIQUE INDEX growth_observation_identity ON growth_observations(site_key,story,visibility_version,public_revision_id,engine,source,observed_at,
 CASE WHEN signal IN ('indexed','excluded','unknown') THEN 'verdict' ELSE signal END);
CREATE TABLE growth_inspections (
 site_key TEXT NOT NULL,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 visibility_version INTEGER NOT NULL,
 public_revision_id INTEGER NOT NULL,
 checked_at TEXT NOT NULL,
 signal TEXT NOT NULL CHECK(signal IN ('indexed','excluded','unknown')),
 last_crawled_at TEXT,
 PRIMARY KEY(site_key,story,visibility_version,public_revision_id,checked_at)
);
CREATE TABLE growth_deliveries (
 site_key TEXT NOT NULL,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 visibility_version INTEGER NOT NULL,
 public_revision_id INTEGER NOT NULL,
 event_type TEXT NOT NULL CHECK(event_type IN ('publish','restore','update_continuation','hide','withdraw','terminal_delete')),
 delivered_at TEXT, response_code INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
 next_attempt_at TEXT, failed_at TEXT, created_at TEXT NOT NULL,
 PRIMARY KEY(site_key,story,visibility_version,public_revision_id,event_type)
);
CREATE TABLE growth_months (
 month TEXT NOT NULL,locale TEXT NOT NULL,
 indexed_pages INTEGER,impressions INTEGER,clicks INTEGER,search_updated_at TEXT,
 ad_impressions INTEGER,earnings TEXT,currency TEXT,ad_page_views INTEGER,active_view_pct TEXT,ads_updated_at TEXT,
 PRIMARY KEY(month,locale)
);
CREATE TABLE growth_performance (
 site_key TEXT NOT NULL,period TEXT NOT NULL,locale TEXT NOT NULL,country TEXT NOT NULL DEFAULT '',
 clicks INTEGER NOT NULL CHECK(clicks>=0),impressions INTEGER NOT NULL CHECK(impressions>=clicks),
 position REAL,limited INTEGER NOT NULL DEFAULT 0,incomplete INTEGER NOT NULL DEFAULT 0,delayed INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL,
 PRIMARY KEY(site_key,period,locale,country)
);
CREATE TABLE growth_checks (
 site_key TEXT NOT NULL,locale TEXT NOT NULL,problem TEXT NOT NULL CHECK(problem IN ('privacy','service_error','unavailable','not_indexable','wrong_canonical','sitemap_errors','missing_link','stalled_job','quota')),
 amount INTEGER NOT NULL CHECK(amount>=0),checked_at TEXT NOT NULL,
 PRIMARY KEY(site_key,locale,problem)
);
CREATE TRIGGER growth_reset_ad_review AFTER UPDATE OF visibility_version ON stories
WHEN new.visibility_version<>old.visibility_version AND new.ad_decision<>'pending' BEGIN
 UPDATE stories SET ad_decision='pending' WHERE id=new.id;
END;
