-- Apply only to the new workspace, after the application migrations.
-- Bind a single host and an independently generated seal outside the source tree.
CREATE TABLE workspace_identity (
    host TEXT PRIMARY KEY,
    seal TEXT NOT NULL,
    active INTEGER NOT NULL CHECK(active IN (0,1))
);
