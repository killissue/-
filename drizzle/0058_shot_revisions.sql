CREATE TABLE shot_revisions (
  run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  scene_id TEXT NOT NULL,
  sequence INTEGER NOT NULL CHECK (sequence > 0),
  request_key TEXT NOT NULL,
  record_json TEXT NOT NULL,
  archive_json TEXT,
  PRIMARY KEY (run_id, scene_id, sequence),
  UNIQUE (run_id, scene_id, request_key)
);
