-- Synthetic directory only. Source identities stay decimal strings or UUIDs.
CREATE TABLE staff_users (
 id TEXT PRIMARY KEY NOT NULL,
 name TEXT NOT NULL,
 email TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(email=lower(email) AND email LIKE '%@example.invalid'),
 password_hash TEXT,
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 verified_at INTEGER,
 activated_at INTEGER,
 disabled_at INTEGER
);
CREATE TABLE staff_grants (
 id INTEGER PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
 role TEXT NOT NULL,
 locale TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 reason TEXT NOT NULL,
 revoked_at INTEGER,
 created_by TEXT REFERENCES staff_users(id),
 revoked_by TEXT REFERENCES staff_users(id),
 created_at INTEGER NOT NULL DEFAULT(unixepoch()),
 CHECK((role='admin' AND locale='*') OR (role='moderator' AND locale<>'*'))
);
CREATE UNIQUE INDEX staff_live_role ON staff_grants(user_id,role,locale) WHERE active=1 AND revoked_at IS NULL;
CREATE INDEX staff_grant_users ON staff_grants(user_id);
CREATE TABLE staff_sessions (
 hash TEXT PRIMARY KEY NOT NULL CHECK(length(hash)=64),
 browser_hash TEXT NOT NULL CHECK(length(browser_hash)=64),
 user_id TEXT NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 pending_secret TEXT,
 mfa_at INTEGER,
 mfa_until INTEGER,
 return_to TEXT,
 retry INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX staff_session_users ON staff_sessions(user_id);
CREATE INDEX staff_session_browsers ON staff_sessions(browser_hash);
CREATE INDEX staff_session_expiry ON staff_sessions(expires_at);
CREATE TABLE staff_mfa (
 user_id TEXT PRIMARY KEY NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
 ciphertext TEXT NOT NULL,
 confirmed_at INTEGER NOT NULL,
 last_counter INTEGER NOT NULL,
 proof_hash TEXT NOT NULL CHECK(length(proof_hash)=64)
);
CREATE TABLE staff_recovery (
 user_id TEXT NOT NULL REFERENCES staff_mfa(user_id) ON DELETE CASCADE,
 code_hash TEXT NOT NULL CHECK(length(code_hash)=64),
 PRIMARY KEY(user_id,code_hash)
);
CREATE TRIGGER staff_credentials_changed AFTER UPDATE OF email,password_hash,activated_at,verified_at,disabled_at ON staff_users
WHEN old.email IS NOT new.email OR old.password_hash IS NOT new.password_hash OR
 old.activated_at IS NOT new.activated_at OR old.verified_at IS NOT new.verified_at OR old.disabled_at IS NOT new.disabled_at
BEGIN
 DELETE FROM staff_sessions WHERE user_id=new.id;
END;
CREATE TRIGGER staff_mfa_reset AFTER DELETE ON staff_mfa BEGIN
 DELETE FROM staff_sessions WHERE user_id=old.user_id;
END;
CREATE TRIGGER staff_browser_rotated AFTER INSERT ON reader_participants BEGIN
 DELETE FROM staff_sessions WHERE browser_hash=new.previous;
END;
