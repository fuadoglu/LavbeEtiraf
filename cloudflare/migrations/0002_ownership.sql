CREATE TABLE ownership (
 story INTEGER PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE,
 session_hash TEXT, owner_hash TEXT, device_hash TEXT,
 recovery_hash TEXT NOT NULL UNIQUE,
 credential_version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE effects (
 kind TEXT NOT NULL,
 event_key TEXT NOT NULL,
 story INTEGER REFERENCES stories(id),
 delivered INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(kind, event_key)
);
CREATE TRIGGER publication_event AFTER UPDATE OF status ON stories
WHEN old.status <> new.status AND new.status IN ('public','withdrawn')
BEGIN
 INSERT INTO effects(kind,event_key,story) VALUES(new.status,new.public_id||':'||new.version,new.id);
END;
