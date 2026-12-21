-- Synthetic automation. Controls cannot supply credentials or enable a network client.
CREATE TABLE automation_controls (
 id INTEGER PRIMARY KEY CHECK(id=1),
 version INTEGER NOT NULL DEFAULT 1,
 supply_version INTEGER NOT NULL DEFAULT 1,
 generate INTEGER NOT NULL DEFAULT 0,
 publish INTEGER NOT NULL DEFAULT 0,
 review INTEGER NOT NULL DEFAULT 0,
 approve INTEGER NOT NULL DEFAULT 0,
 languages TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(languages)),
 pilot TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(pilot)),
 model_profile TEXT,
 story_model TEXT,
 story_rotation INTEGER NOT NULL DEFAULT 0,
 generation_budget INTEGER NOT NULL DEFAULT 0 CHECK(generation_budget>=0),
 review_budget INTEGER NOT NULL DEFAULT 0 CHECK(review_budget>=0),
 monthly_budget INTEGER NOT NULL DEFAULT 0 CHECK(monthly_budget>=0),
 CHECK(publish<=generate AND approve<=review)
);
INSERT INTO automation_controls(id) VALUES(1);
CREATE TABLE ai_production_rules (
 kind TEXT NOT NULL CHECK(kind IN ('confession','comment')),
 locale TEXT NOT NULL,
 category TEXT NOT NULL,
 minimum INTEGER NOT NULL CHECK(minimum>=0),
 maximum INTEGER NOT NULL CHECK(maximum>=minimum),
 ceiling INTEGER NOT NULL CHECK(ceiling>=0 AND ceiling<=maximum),
 PRIMARY KEY(kind,locale,category)
);
CREATE TABLE ai_production_tasks (
 id INTEGER PRIMARY KEY,
 day TEXT NOT NULL,
 batch TEXT NOT NULL,
 slot INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('confession','comment')),
 locale TEXT NOT NULL,
 category TEXT NOT NULL,
 subject TEXT,
 status TEXT NOT NULL CHECK(status IN ('reserved','draft','failed','expired','published','withdrawn','skipped')),
 parent INTEGER REFERENCES stories(id),
 parent_version INTEGER,
 editor_scope TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 lease_until TEXT,
 ciphertext TEXT,
 fingerprint TEXT UNIQUE,
 premise TEXT UNIQUE,
 title_hash TEXT UNIQUE,
 signatures TEXT,
 opening TEXT,
 ending TEXT,
 similarity TEXT,
 assessment TEXT CHECK(assessment IN ('natural','language','setting','repeat','risk')),
 published_at TEXT,
 published_id INTEGER,
 actor TEXT,
 UNIQUE(day,locale,category,kind,slot),
 CHECK((kind='comment')=(parent IS NOT NULL)),
 CHECK((status='reserved')=(lease_until IS NOT NULL)),
 CHECK((status='draft')=(ciphertext IS NOT NULL)),
 CHECK((status IN ('published','withdrawn'))=(published_at IS NOT NULL AND published_id IS NOT NULL))
);
CREATE INDEX ai_by_state ON ai_production_tasks(locale,status,id);
CREATE INDEX ai_by_batch ON ai_production_tasks(batch);
CREATE INDEX ai_by_scope ON ai_production_tasks(editor_scope,locale,kind,day);
CREATE INDEX ai_expiry ON ai_production_tasks(status,day,lease_until);
CREATE UNIQUE INDEX ai_one_question ON ai_production_tasks(parent) WHERE status IN ('reserved','draft','published','withdrawn');
CREATE TABLE automation_usage (
 id INTEGER PRIMARY KEY,
 request_key TEXT NOT NULL UNIQUE,
 day TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('generate','quality','review')),
 kind TEXT NOT NULL,
 locale TEXT NOT NULL,
 model TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('reserved','completed','failed')),
 reserved_cents INTEGER NOT NULL CHECK(reserved_cents>0),
 input_tokens INTEGER,
 output_tokens INTEGER,
 estimated_microcents INTEGER,
 task INTEGER REFERENCES ai_production_tasks(id),
 created_at TEXT NOT NULL,
 committed INTEGER GENERATED ALWAYS AS
  (CASE WHEN status='completed' AND input_tokens>0 AND output_tokens>0 AND estimated_microcents>0 THEN estimated_microcents
   ELSE MAX(COALESCE(estimated_microcents,0),reserved_cents*1000000) END) VIRTUAL
);
CREATE INDEX automation_costs ON automation_usage(day,purpose);
CREATE TABLE automation_ticks (
 job TEXT PRIMARY KEY CHECK(job IN ('ai_review','ai_generation','ai_expiry')),
 tick TEXT NOT NULL,
 lease_until TEXT NOT NULL,
 nonce TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('running','complete','failed')),
 attempted INTEGER NOT NULL DEFAULT 0,
 failed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE ai_reviews (
 id INTEGER PRIMARY KEY,
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('confession','comment')),
 target INTEGER NOT NULL,
 version INTEGER NOT NULL,
 parent_version INTEGER NOT NULL,
 locale TEXT NOT NULL,
 scope TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('working','local','shadow','approved','failed','stale')),
 verdict TEXT CHECK(verdict IN ('safe','review','urgent')),
 reason TEXT,
 submitted_at TEXT NOT NULL,
 created_at TEXT NOT NULL,
 sample INTEGER NOT NULL DEFAULT 0,
 wait_seconds INTEGER,
 human_decision TEXT,
 hidden_at TEXT,
 restored_at TEXT,
 UNIQUE(kind,target)
);
CREATE INDEX ai_review_scope ON ai_reviews(scope,id);
CREATE INDEX ai_review_queue ON ai_reviews(locale,kind,state,sample,id);
CREATE INDEX ai_review_leases ON ai_reviews(state,created_at);
CREATE TABLE ai_stops (scope TEXT PRIMARY KEY);
CREATE INDEX ai_stories_by_date ON stories(published_at,locale,category_key,origin);
CREATE INDEX ai_comments_by_date ON reader_comments(published_at,story,origin);
CREATE INDEX ai_guest_comments ON reader_comments(created_at) WHERE origin='guest' AND status='unpublished';
CREATE TRIGGER ai_story_supply AFTER UPDATE OF status,locale,category_key,published_at ON stories BEGIN
 UPDATE automation_controls SET supply_version=supply_version+1 WHERE id=1 AND generate=1;
END;
CREATE TRIGGER ai_story_added AFTER INSERT ON stories WHEN new.published_at IS NOT NULL BEGIN
 UPDATE automation_controls SET supply_version=supply_version+1 WHERE id=1 AND generate=1;
END;
CREATE TRIGGER ai_pending_added AFTER INSERT ON write_revisions WHEN new.status='pending' BEGIN
 UPDATE automation_controls SET supply_version=supply_version+1 WHERE id=1 AND generate=1;
END;
CREATE TRIGGER ai_pending_done AFTER UPDATE OF status ON write_revisions BEGIN
 UPDATE automation_controls SET supply_version=supply_version+1 WHERE id=1 AND generate=1;
END;
CREATE TRIGGER ai_comment_supply AFTER UPDATE OF status ON reader_comments BEGIN
 UPDATE automation_controls SET supply_version=supply_version+1 WHERE id=1 AND generate=1;
END;
CREATE TRIGGER ai_comment_added AFTER INSERT ON reader_comments BEGIN
 UPDATE automation_controls SET supply_version=supply_version+1 WHERE id=1 AND generate=1;
END;
CREATE TRIGGER ai_task_added AFTER INSERT ON ai_production_tasks BEGIN
 UPDATE automation_controls SET supply_version=supply_version+1 WHERE id=1;
END;
CREATE TRIGGER ai_task_changed AFTER UPDATE OF status ON ai_production_tasks WHEN new.status<>old.status BEGIN
 UPDATE automation_controls SET supply_version=supply_version+1 WHERE id=1;
 INSERT INTO staff_audit(actor,action,target)
 SELECT COALESCE(new.actor,'automation'),CASE new.status WHEN 'published' THEN 'ai_publish' WHEN 'withdrawn' THEN 'ai_withdraw' ELSE 'ai_skip' END,'task:'||new.id
 WHERE new.status IN ('published','withdrawn','skipped');
END;
CREATE TRIGGER ai_task_withdraw AFTER UPDATE OF status ON ai_production_tasks WHEN old.status='published' AND new.status='withdrawn' BEGIN
 UPDATE stories SET status=CASE WHEN status='public' THEN 'withdrawn' ELSE status END,
  public_before_hide=0,republish_requested_at=NULL,version=version+1
 WHERE new.kind='confession' AND id=new.published_id AND origin='ai' AND status IN ('public','hidden');
 UPDATE ai_production_tasks SET status='skipped',lease_until=NULL,ciphertext=NULL,updated_at=new.updated_at,actor=new.actor
 WHERE new.kind='confession' AND parent=new.published_id AND status IN ('reserved','draft');
 UPDATE reader_comments SET status='withdrawn',body='',approved=0
 WHERE new.kind='comment' AND id=new.published_id AND story=new.parent AND origin='ai' AND status IN ('public','hidden');
 UPDATE reader_comments SET status='hidden',approved=0,body='',version=version+1
 WHERE new.kind='comment' AND parent=new.published_id AND story=new.parent AND status='public';
END;
CREATE TRIGGER ai_observe_story AFTER INSERT ON staff_story_commands WHEN new.revision=1 AND new.decision IN ('approve','request_changes','reject') BEGIN
 UPDATE ai_reviews SET human_decision=CASE WHEN new.decision='approve' AND new.destination_locale<>new.source_locale THEN 'request_changes' ELSE new.decision END,
  wait_seconds=max(0,unixepoch(new.created_at)-unixepoch(submitted_at))
 WHERE kind='confession' AND target=new.story AND state='shadow' AND human_decision IS NULL;
END;
-- A human topic correction creates an approved replacement after the
-- command row and cancels the original revision inside the same batch.
CREATE TRIGGER ai_observe_correction AFTER UPDATE OF status ON write_revisions
 WHEN new.revision=1 AND old.status='pending' AND new.status='cancelled' BEGIN
 UPDATE ai_reviews SET human_decision='request_changes'
 WHERE kind='confession' AND target=new.story AND state='shadow' AND human_decision='approve';
END;
CREATE TRIGGER ai_observe_comment AFTER INSERT ON staff_participation_commands WHEN new.kind='comment' AND new.decision IN ('approve','reject') BEGIN
 UPDATE ai_reviews SET human_decision=new.decision,wait_seconds=max(0,unixepoch(new.created_at)-unixepoch(submitted_at))
 WHERE kind='comment' AND target=new.target_id AND state='shadow' AND human_decision IS NULL;
END;
CREATE TRIGGER ai_observe_visibility AFTER INSERT ON moderation_decisions BEGIN
 UPDATE ai_reviews SET hidden_at=CASE WHEN new.decision LIKE 'hide%' THEN new.created_at ELSE hidden_at END,
  restored_at=CASE WHEN new.decision LIKE 'restore%' THEN new.created_at ELSE restored_at END,sample=0
 WHERE kind=new.target_type AND target=new.target_id AND state IN ('shadow','approved');
END;
CREATE TRIGGER ai_false_safe AFTER UPDATE OF hidden_at,human_decision ON ai_reviews
 WHEN new.verdict='safe' AND (new.hidden_at IS NOT NULL OR new.human_decision IN ('reject','request_changes'))
BEGIN
 INSERT OR IGNORE INTO ai_stops(scope) VALUES(new.scope);
 UPDATE ai_reviews SET sample=1 WHERE scope=new.scope AND state='approved' AND hidden_at IS NULL;
END;
CREATE VIEW ai_candidates AS
 SELECT s.id story,'confession' kind,s.id target,s.version,s.version parent_version,s.locale,r.category_key category,r.subtopic_key subject,r.title,r.body,
  r.author_display_name author,r.submitted_at,'' context
 FROM write_revisions r JOIN stories s ON s.id=r.story
 WHERE r.revision=1 AND r.age_confirmed_at IS NOT NULL AND r.status='pending' AND s.origin='guest' AND s.status='unpublished'
 AND s.ever_public=0 AND s.approved=0 AND s.public_revision IS NULL AND s.deleted_at IS NULL AND s.published_at IS NULL
 AND s.staff_assignee_id IS NULL AND s.republish_requested_at IS NULL AND NOT EXISTS(SELECT 1 FROM write_revisions rr WHERE rr.story=s.id AND rr.revision>1)
 UNION ALL
 SELECT s.id,'comment',c.id,c.version,s.version,s.locale,s.category_key,NULL,'',c.body,NULL,c.created_at,s.title||char(10)||s.body
 FROM reader_comments c JOIN stories s ON s.id=c.story
 WHERE c.origin='guest' AND c.parent IS NULL AND c.status='unpublished' AND c.published_at IS NULL AND c.approved=0
 AND s.status='public' AND s.approved=1 AND s.published_at IS NOT NULL AND s.public_revision IS NOT NULL AND s.deleted_at IS NULL
 AND s.reviews_open=1 AND s.staff_assignee_id IS NULL AND s.republish_requested_at IS NULL;
CREATE VIEW ai_cases AS
 SELECT v.id,v.story,v.target,v.kind,v.locale,v.scope,
 CASE WHEN v.state='approved' THEN 'sample' ELSE 'urgent' END bucket
 FROM ai_reviews v JOIN stories s ON s.id=v.story AND s.locale=v.locale AND s.deleted_at IS NULL
 LEFT JOIN reader_comments m ON v.kind='comment' AND m.story=v.story AND m.id=v.target
 LEFT JOIN write_revisions r ON v.kind='confession' AND r.story=v.story AND r.revision=1
 WHERE (v.state='approved' AND v.sample=1 AND s.status='public' AND s.approved=1 AND
 ((v.kind='confession' AND s.public_revision=1 AND r.status='approved') OR (v.kind='comment' AND m.status='public' AND m.approved=1)))
 OR (v.verdict='urgent' AND v.state IN ('local','shadow') AND s.version=v.parent_version AND
 ((v.kind='confession' AND s.status='unpublished' AND r.status='pending') OR
 (v.kind='comment' AND s.status='public' AND s.approved=1 AND m.status='unpublished' AND m.version=v.version)));
