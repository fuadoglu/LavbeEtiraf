-- Durable local queue. No request data, provider credentials or personal payloads.
CREATE TABLE job_clock (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 tick INTEGER NOT NULL CHECK(tick>=0)
);
CREATE TABLE job_queue (
 job TEXT NOT NULL CHECK(job IN ('indexnow','sitemap','reports','inspect','cache','readers','retention','monitor','calendar','ai_review','ai_generation','ai_expiry')),
 tick INTEGER NOT NULL CHECK(tick>=0),
 available INTEGER NOT NULL,
 state TEXT NOT NULL DEFAULT 'waiting' CHECK(state IN ('waiting','running','done','dead')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 lease TEXT,
 finished INTEGER,
 PRIMARY KEY (job,tick),
 CHECK((state='running')=(lease IS NOT NULL))
);
CREATE INDEX queue_ready ON job_queue(state,available,tick);
CREATE UNIQUE INDEX single_job_lease ON job_queue(job) WHERE state='running';
CREATE INDEX queue_history ON job_queue(finished) WHERE state='done';
CREATE TABLE job_signals (
 job TEXT PRIMARY KEY, succeeded INTEGER, failed INTEGER, failures INTEGER NOT NULL DEFAULT 0,
 work INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE lab_alerts (
 tick INTEGER PRIMARY KEY, blocked INTEGER NOT NULL, dead INTEGER NOT NULL
);
CREATE TABLE retention_hold (
 story INTEGER PRIMARY KEY REFERENCES stories(id), held INTEGER NOT NULL CHECK(held IN (0,1))
);
CREATE INDEX retention_closed_reports ON reader_report_groups(status,resolved_at);
CREATE INDEX retention_closed_appeals ON reader_appeals(status,reviewed_at);
CREATE INDEX retention_rejected_decisions ON staff_story_commands(decision,created_at);
CREATE INDEX retention_rejected_parts ON staff_participation_commands(decision,created_at);
CREATE INDEX retention_deleted ON stories(status,deleted_at);
CREATE TABLE job_minutes (tick INTEGER PRIMARY KEY);
CREATE INDEX queue_prior ON job_queue(job,tick) WHERE state='waiting';
CREATE TRIGGER job_expired AFTER UPDATE OF state ON job_queue WHEN new.state='dead' AND old.state='running' AND old.available<=new.finished BEGIN
 INSERT INTO job_signals(job,failed,failures) VALUES(new.job,new.finished,1)
 ON CONFLICT(job) DO UPDATE SET failed=excluded.failed, failures=job_signals.failures+1;
END;
CREATE TRIGGER prune_discovery_ticket AFTER DELETE ON job_queue WHEN old.state='done' BEGIN
 DELETE FROM discovery_tickets WHERE job=old.job AND slot=old.tick;
END;
