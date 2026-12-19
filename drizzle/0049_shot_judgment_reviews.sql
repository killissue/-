CREATE TABLE shot_judgment_reviews (
  run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  scene_id TEXT NOT NULL,
  review_json TEXT NOT NULL,
  PRIMARY KEY (run_id, scene_id)
);
