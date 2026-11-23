CREATE TABLE design_revisions (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  at TEXT NOT NULL,
  event_json TEXT NOT NULL,
  state_json TEXT NOT NULL,
  PRIMARY KEY (project_id, revision)
);
