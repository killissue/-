CREATE TABLE forma_context (
 project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 scope INTEGER NOT NULL, revision INTEGER NOT NULL, config TEXT NOT NULL,
 PRIMARY KEY(project_id,scope)
);
CREATE TABLE forma_snapshots (
 id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 scope INTEGER NOT NULL, saved TEXT NOT NULL, digest TEXT NOT NULL, payload TEXT NOT NULL
);
CREATE INDEX forma_snapshot_lookup ON forma_snapshots(project_id,scope,id);
