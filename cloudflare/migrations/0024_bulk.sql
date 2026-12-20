-- The encrypted, short-lived preview follows its originating browser's MFA rotation.
CREATE TABLE staff_bulk_previews (
 id TEXT PRIMARY KEY NOT NULL,
 actor TEXT NOT NULL REFERENCES staff_users(id),
 session_hash TEXT NOT NULL REFERENCES staff_sessions(hash) ON UPDATE CASCADE ON DELETE CASCADE,
 language TEXT NOT NULL,
 expires INTEGER NOT NULL,
 payload TEXT NOT NULL
);
CREATE INDEX staff_bulk_preview_expiry ON staff_bulk_previews(expires);
CREATE INDEX staff_bulk_preview_session ON staff_bulk_previews(session_hash);
CREATE TABLE staff_bulk_receipts (
 id TEXT PRIMARY KEY NOT NULL,
 actor TEXT NOT NULL REFERENCES staff_users(id),
 nonce TEXT UNIQUE NOT NULL,
 total INTEGER NOT NULL CHECK(total>0),
 reason TEXT CHECK(reason IN ('topic_edition','authorized_reissue')),
 created_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TABLE staff_bulk_rows (
 batch TEXT NOT NULL REFERENCES staff_bulk_receipts(id),
 ordinal INTEGER NOT NULL,
 fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64),
 original INTEGER CHECK(original=1),
 public_id TEXT NOT NULL UNIQUE,
 revision INTEGER NOT NULL,
 PRIMARY KEY(batch,ordinal),
 UNIQUE(fingerprint,original)
);
