CREATE TABLE transfer_accounts (
 id TEXT PRIMARY KEY NOT NULL,
 login_hash TEXT UNIQUE NOT NULL CHECK(length(login_hash)=64),
 password_hash TEXT NOT NULL,
 staff_enrolled_at TEXT,
 had_staff_grant INTEGER NOT NULL CHECK(had_staff_grant IN (0,1)),
 auth_version INTEGER NOT NULL DEFAULT 1
);
ALTER TABLE ownership ADD COLUMN legacy_owner TEXT REFERENCES transfer_accounts(id);
ALTER TABLE reader_comments ADD COLUMN legacy_owner TEXT REFERENCES transfer_accounts(id);
ALTER TABLE reader_comments ADD COLUMN owner_cookie_hash TEXT;
ALTER TABLE reader_comments ADD COLUMN credential_version INTEGER NOT NULL DEFAULT 1;
CREATE INDEX legacy_story_owner ON ownership(legacy_owner,story DESC) WHERE legacy_owner IS NOT NULL;
CREATE INDEX legacy_comment_owner ON reader_comments(legacy_owner,id DESC) WHERE legacy_owner IS NOT NULL;
CREATE VIEW transferable_items AS
 SELECT o.legacy_owner AS account_id,'confession' AS kind,s.public_id AS item,s.locale AS locale,
 o.credential_version AS credential_version,s.id AS item_id
 FROM ownership o JOIN stories s ON s.id=o.story
 WHERE o.legacy_owner IS NOT NULL AND s.status!='deleted' AND s.deleted_at IS NULL
 UNION ALL
 SELECT m.legacy_owner,'comment',m.public_id,s.locale,m.credential_version,m.id
 FROM reader_comments m JOIN stories s ON s.id=m.story
 WHERE m.legacy_owner IS NOT NULL AND m.status!='deleted' AND s.status!='deleted' AND s.deleted_at IS NULL;
CREATE VIEW transferable_accounts AS
 SELECT a.id,a.login_hash,a.password_hash,a.auth_version FROM transfer_accounts a
 WHERE a.staff_enrolled_at IS NULL AND a.had_staff_grant=0
 AND EXISTS (SELECT 1 FROM transferable_items i WHERE i.account_id=a.id);
CREATE TABLE transfer_proofs (
 session_hash TEXT PRIMARY KEY NOT NULL,
 rotated_from TEXT UNIQUE,
 account_id TEXT NOT NULL REFERENCES transfer_accounts(id) ON DELETE CASCADE,
 expires INTEGER NOT NULL,
 kind TEXT CHECK(kind IN ('confession','comment')),
 item TEXT,
 credential_version INTEGER,
 code_hash TEXT UNIQUE
);
CREATE INDEX transfer_expiration ON transfer_proofs(expires);
CREATE INDEX transfer_accounts_proofs ON transfer_proofs(account_id);
CREATE VIEW transfer_access AS
 SELECT p.session_hash,p.account_id,p.kind,p.item,p.credential_version,p.code_hash FROM transfer_proofs p
 JOIN transfer_accounts a ON a.id=p.account_id
 WHERE a.staff_enrolled_at IS NULL AND a.had_staff_grant=0 AND p.expires>unixepoch();
CREATE TRIGGER transfer_account_updated AFTER UPDATE OF login_hash,password_hash,staff_enrolled_at,had_staff_grant ON transfer_accounts BEGIN
 UPDATE transfer_accounts SET auth_version=auth_version+1 WHERE id=new.id;
 DELETE FROM transfer_proofs WHERE account_id=new.id;
END;
CREATE TRIGGER transfer_session_rotated AFTER INSERT ON transfer_proofs WHEN new.rotated_from IS NOT NULL BEGIN
 INSERT INTO session_rotations(old,hash) VALUES(new.rotated_from,new.session_hash);
END;
CREATE TRIGGER transfer_story_released AFTER UPDATE OF legacy_owner ON ownership WHEN old.legacy_owner IS NOT NULL BEGIN
 UPDATE transfer_proofs SET kind=NULL,item=NULL,credential_version=NULL,code_hash=NULL
 WHERE account_id=old.legacy_owner AND kind='confession' AND item=(SELECT public_id FROM stories WHERE id=old.story);
END;
CREATE TRIGGER transfer_comment_released AFTER UPDATE OF legacy_owner ON reader_comments WHEN old.legacy_owner IS NOT NULL BEGIN
 UPDATE transfer_proofs SET kind=NULL,item=NULL,credential_version=NULL,code_hash=NULL
 WHERE account_id=old.legacy_owner AND kind='comment' AND item=old.public_id;
END;
