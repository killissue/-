CREATE TABLE scene_resource_plans (
  scene_id INTEGER PRIMARY KEY REFERENCES scenes(id) ON DELETE CASCADE,
  record_json TEXT NOT NULL
);
CREATE TABLE project_resource_workflows (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  record_json TEXT NOT NULL
);
