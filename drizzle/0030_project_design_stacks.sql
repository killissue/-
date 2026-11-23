CREATE TABLE project_design_stacks (
  project_id INTEGER PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  record_json TEXT NOT NULL
);
