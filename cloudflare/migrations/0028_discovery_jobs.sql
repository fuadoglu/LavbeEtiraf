-- Scheduling receipts hold counters only. The single unfinished receipt is
-- transaction-local and is finalized before any other D1 batch can run.
CREATE TABLE discovery_tickets (
 site_key TEXT NOT NULL,
 job TEXT NOT NULL CHECK(job IN ('indexnow','sitemap','reports','inspect','webmaster')),
 slot INTEGER NOT NULL CHECK(slot>0 AND slot%60=0),
 settled INTEGER NOT NULL DEFAULT 0 CHECK(settled IN (0,1)),
 processed INTEGER NOT NULL DEFAULT 0,
 delivered INTEGER NOT NULL DEFAULT 0,
 retried INTEGER NOT NULL DEFAULT 0,
 failed INTEGER NOT NULL DEFAULT 0,
 skipped INTEGER NOT NULL DEFAULT 0,
 CHECK(processed=delivered+retried+failed),
 PRIMARY KEY(job,slot,site_key)
);
CREATE UNIQUE INDEX discovery_active_ticket ON discovery_tickets(site_key,job) WHERE settled=0;
CREATE TABLE discovery_tasks (
 site_key TEXT NOT NULL,
 task TEXT NOT NULL,
 work_day TEXT NOT NULL,
 attempted_at TEXT NOT NULL,
 completed_at TEXT,
 attempts INTEGER NOT NULL CHECK(attempts>0),
 last_issue TEXT CHECK(last_issue IN ('timeout','quota','denied','redirect','invalid')),
 next_attempt_at TEXT,
 cursor INTEGER NOT NULL DEFAULT 0,batch_key TEXT,
 PRIMARY KEY(site_key,task)
);
CREATE TABLE discovery_outbox (
 id INTEGER PRIMARY KEY,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 locale TEXT NOT NULL,
 kind TEXT NOT NULL,
 lock_version INTEGER NOT NULL,
 event_type TEXT NOT NULL CHECK(event_type IN ('publish','restore','update_continuation','hide','withdraw','terminal_delete')),
 visibility_version INTEGER NOT NULL,
 public_revision_id INTEGER NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','retry','superseded','delivered','failed')),
 site_key TEXT,
 created_at TEXT,
 last_attempt_at TEXT,
 next_attempt_at TEXT,
 attempts INTEGER NOT NULL DEFAULT 0,
 response_code INTEGER,
 UNIQUE(story,kind,lock_version)
);
CREATE INDEX discovery_pending ON discovery_outbox(state,next_attempt_at,id);
CREATE INDEX discovery_latest ON discovery_outbox(story,kind,id);
CREATE INDEX discovery_history ON discovery_outbox(story,state,last_attempt_at);
CREATE INDEX discovery_unacknowledged ON effects(delivered,story,kind);
CREATE TRIGGER discovery_direct_publication AFTER INSERT ON stories
WHEN new.staff_actor IS NOT NULL AND new.status='public' AND new.ever_public=1 AND new.approved=1 BEGIN
 INSERT OR IGNORE INTO effects(kind,event_key,story) VALUES('public',new.public_id||':'||new.version,new.id);
END;
CREATE VIEW discovery_current_effects AS
 SELECT s.id story,s.locale,e.kind,s.version lock_version,s.visibility_version,coalesce(s.public_revision,0) public_revision_id,
 CASE e.kind WHEN 'public' THEN CASE WHEN EXISTS (SELECT 1 FROM discovery_outbox old WHERE old.story=s.id AND old.kind IN ('withdrawn','hide')
   AND NOT EXISTS(SELECT 1 FROM discovery_outbox later WHERE later.story=s.id AND later.id>old.id AND later.kind='public'))
   THEN 'restore' ELSE 'publish' END
  WHEN 'withdrawn' THEN 'withdraw' ELSE e.kind END event_type
 FROM effects e JOIN stories s ON s.id=e.story AND e.event_key=s.public_id||':'||s.version
 WHERE e.delivered=0 AND s.ever_public=1 AND e.kind IN ('public','withdrawn','hide','terminal_delete','update_continuation');
CREATE TRIGGER discovery_enqueued AFTER INSERT ON effects WHEN new.delivered=0 BEGIN
 INSERT OR IGNORE INTO discovery_outbox(story,locale,kind,lock_version,visibility_version,public_revision_id,event_type)
 SELECT * FROM discovery_current_effects WHERE story=new.story AND kind=new.kind;
END;
CREATE TRIGGER discovery_supersede AFTER INSERT ON discovery_outbox WHEN new.event_type IN ('hide','withdraw','terminal_delete') BEGIN
 UPDATE discovery_outbox SET state='superseded',next_attempt_at=NULL WHERE story=new.story AND id<new.id
 AND event_type IN ('publish','restore','update_continuation') AND state IN ('pending','retry');
END;
CREATE TRIGGER discovery_result AFTER UPDATE OF attempts ON discovery_outbox WHEN new.attempts>old.attempts BEGIN
 UPDATE discovery_tickets SET processed=processed+1,delivered=delivered+(new.state='delivered'),
 retried=retried+(new.state='retry'),failed=failed+(new.state='failed')
 WHERE site_key=new.site_key AND job='indexnow' AND settled=0;
 INSERT INTO growth_deliveries(site_key,story,visibility_version,public_revision_id,event_type,delivered_at,
  response_code,attempts,next_attempt_at,failed_at,created_at)
 VALUES(new.site_key,new.story,new.visibility_version,new.public_revision_id,new.event_type,
  CASE WHEN new.state='delivered' THEN new.last_attempt_at END,new.response_code,new.attempts,new.next_attempt_at,
  CASE WHEN new.state='failed' THEN new.last_attempt_at END,new.created_at)
 ON CONFLICT(site_key,story,visibility_version,public_revision_id,event_type) DO UPDATE SET
 delivered_at=excluded.delivered_at,response_code=excluded.response_code,attempts=excluded.attempts,
 next_attempt_at=excluded.next_attempt_at,failed_at=excluded.failed_at WHERE growth_deliveries.delivered_at IS NULL;
 INSERT OR IGNORE INTO receipt(kind,event_key) SELECT new.kind,public_id||':'||new.lock_version FROM stories
 WHERE id=new.story AND new.state='delivered';
END;
CREATE TABLE discovery_attempts (
 site_key TEXT NOT NULL,story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 visibility_version INTEGER NOT NULL,public_revision_id INTEGER NOT NULL,
 work_day TEXT NOT NULL,window_hours INTEGER,
 attempted_at TEXT NOT NULL,next_attempt_at TEXT,
 issue TEXT CHECK(issue IN ('timeout','quota','denied','redirect','invalid')),
 signal TEXT CHECK(signal IN ('indexed','excluded','unknown')),
 CHECK((issue IS NULL)=(signal IS NOT NULL)),
 PRIMARY KEY(site_key,story,visibility_version,public_revision_id,attempted_at)
);
CREATE INDEX discovery_daily ON discovery_attempts(site_key,work_day,window_hours);
CREATE TRIGGER discovery_inspected AFTER INSERT ON discovery_attempts BEGIN
 UPDATE discovery_tickets SET processed=processed+1,delivered=delivered+(new.issue IS NULL),
 retried=retried+CASE WHEN new.issue IN ('timeout','quota') THEN 1 ELSE 0 END,
 failed=failed+CASE WHEN new.issue IN ('redirect','denied','invalid') THEN 1 ELSE 0 END
 WHERE site_key=new.site_key AND job='inspect' AND settled=0;
 INSERT INTO discovery_tasks(site_key,task,work_day,attempted_at,completed_at,attempts,last_issue)
 VALUES(new.site_key,'inspect',new.work_day,new.attempted_at,CASE WHEN new.issue IS NULL THEN new.attempted_at END,1,new.issue)
 ON CONFLICT(site_key,task) DO UPDATE SET work_day=new.work_day,attempted_at=new.attempted_at,
 completed_at=coalesce(excluded.completed_at,discovery_tasks.completed_at),last_issue=new.issue,
 attempts=CASE WHEN discovery_tasks.work_day=new.work_day THEN discovery_tasks.attempts+1 ELSE 1 END;
 INSERT INTO growth_inspections(site_key,story,visibility_version,public_revision_id,checked_at,signal,last_crawled_at)
 SELECT new.site_key,new.story,new.visibility_version,new.public_revision_id,new.attempted_at,new.signal,
 CASE WHEN new.signal='indexed' THEN new.attempted_at END WHERE new.issue IS NULL;
END;
CREATE TABLE discovery_report_samples (
 site_key TEXT NOT NULL, period TEXT NOT NULL, locale TEXT NOT NULL, country TEXT NOT NULL DEFAULT '',
 clicks INTEGER NOT NULL CHECK(clicks>=0),impressions INTEGER NOT NULL CHECK(impressions>=clicks),
 position REAL CHECK(position>0),limited INTEGER NOT NULL DEFAULT 0 CHECK(limited IN (0,1)),
 incomplete INTEGER NOT NULL DEFAULT 0 CHECK(incomplete IN (0,1)),
 CHECK(country='' OR country GLOB '[A-Z][A-Z][A-Z]'),
 CHECK(period GLOB '????-??-??' AND date(period,'+0 days') IS NOT NULL AND date(period,'+0 days')=period),
 PRIMARY KEY(site_key,locale,period,country)
);
