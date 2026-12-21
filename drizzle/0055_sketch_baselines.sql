CREATE TABLE sketch_baselines (
 project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 sketch_id TEXT NOT NULL, version INTEGER NOT NULL, baseline TEXT NOT NULL,
 PRIMARY KEY(project_id,sketch_id)
);
