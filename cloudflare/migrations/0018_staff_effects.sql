CREATE TABLE staff_audit (
 id INTEGER PRIMARY KEY,
 actor TEXT NOT NULL,
 action TEXT NOT NULL,
 target TEXT NOT NULL,
 created_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TABLE staff_mail (
 recipient TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('invite','profile')),
 payload TEXT NOT NULL,
 expires INTEGER NOT NULL,
 PRIMARY KEY(recipient,kind)
);
CREATE INDEX staff_mail_expiry ON staff_mail(expires);
