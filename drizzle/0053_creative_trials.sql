CREATE TABLE creative_trials (
  id TEXT PRIMARY KEY NOT NULL,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  profile TEXT NOT NULL,
  record_json TEXT NOT NULL
);
CREATE INDEX creative_trials_profile ON creative_trials(profile);
CREATE INDEX creative_trials_project ON creative_trials(project_id);
