CREATE TABLE staff_invitations (
 recipient TEXT PRIMARY KEY NOT NULL CHECK(length(recipient)=64),
 code_hash TEXT NOT NULL UNIQUE CHECK(length(code_hash)=64),
 user_id TEXT NOT NULL UNIQUE,
 display_name TEXT NOT NULL,
 locale TEXT NOT NULL,
 expected_version INTEGER CHECK(expected_version IS NULL OR expected_version>0),
 expires INTEGER NOT NULL
);
CREATE INDEX staff_invite_deadline ON staff_invitations(expires);
CREATE TABLE staff_grant_receipts (
 command TEXT PRIMARY KEY NOT NULL CHECK(length(command)=64),
 fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64)
);
CREATE INDEX staff_grant_order ON staff_grants(role,locale,id);
CREATE TRIGGER staff_setup_complete AFTER INSERT ON staff_users BEGIN
 DELETE FROM staff_invitations WHERE user_id=new.id;
END;
CREATE TRIGGER staff_reset_invalid AFTER UPDATE OF email,password_hash,activated_at,verified_at,disabled_at ON staff_users
WHEN old.email IS NOT new.email OR old.password_hash IS NOT new.password_hash OR
 old.activated_at IS NOT new.activated_at OR old.verified_at IS NOT new.verified_at OR old.disabled_at IS NOT new.disabled_at
BEGIN
 DELETE FROM staff_invitations WHERE user_id=new.id;
END;
CREATE TRIGGER staff_last_grant_revoked AFTER UPDATE OF active,revoked_at ON staff_grants
WHEN (new.active=0 OR new.revoked_at IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM staff_grants WHERE user_id=new.user_id AND active=1 AND revoked_at IS NULL)
BEGIN
 DELETE FROM staff_sessions WHERE user_id=new.user_id;
 DELETE FROM staff_invitations WHERE user_id=new.user_id;
END;
