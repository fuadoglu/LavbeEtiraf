CREATE TABLE reader_limits(bucket TEXT PRIMARY KEY,n INTEGER NOT NULL,expires INTEGER NOT NULL);
CREATE INDEX reader_expiry ON reader_limits(expires);
CREATE TABLE support(
 story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 device_hash TEXT NOT NULL, active INTEGER NOT NULL CHECK(active in (0,1)), changed_at TEXT NOT NULL,
 PRIMARY KEY(story,device_hash)
);
CREATE INDEX support_lists ON support(device_hash,active,changed_at DESC,story DESC);
CREATE TABLE support_requests(
 device_hash TEXT NOT NULL, request_key TEXT NOT NULL, story INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE, desired INTEGER NOT NULL,
 PRIMARY KEY(device_hash,request_key)
);
CREATE TRIGGER support_action AFTER INSERT ON support_requests BEGIN
 INSERT INTO support(story,device_hash,active,changed_at) VALUES(new.story,new.device_hash,new.desired,strftime('%Y-%m-%d %H:%M:%f','now'))
 ON CONFLICT(story,device_hash) DO UPDATE SET active=excluded.active,changed_at=excluded.changed_at WHERE active<>excluded.active;
END;
CREATE TRIGGER counted_support AFTER INSERT ON support WHEN new.active=1 BEGIN
 UPDATE stories SET active_supports=active_supports+1 WHERE id=new.story;
END;
CREATE TRIGGER changed_support AFTER UPDATE OF active ON support WHEN new.active<>old.active BEGIN
 UPDATE stories SET active_supports=max(0,active_supports+new.active-old.active) WHERE id=new.story;
END;
CREATE INDEX ownership_sessions ON ownership(session_hash);
CREATE INDEX ownership_devices ON ownership(device_hash);
