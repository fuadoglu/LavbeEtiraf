ALTER TABLE staff_users ADD COLUMN profile_version INTEGER NOT NULL DEFAULT 1 CHECK(profile_version>0);
CREATE TABLE staff_profile_pending (
 session_hash TEXT PRIMARY KEY NOT NULL REFERENCES staff_sessions(hash) ON UPDATE CASCADE ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,
 email TEXT NOT NULL COLLATE NOCASE CHECK(email=lower(email) AND email LIKE '%@example.invalid'),
 code_hash TEXT NOT NULL CHECK(length(code_hash)=64),
 expires INTEGER NOT NULL
);
CREATE INDEX staff_profile_expiry ON staff_profile_pending(expires);
