CREATE TABLE review_learning (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  detector TEXT NOT NULL,
  model TEXT NOT NULL,
  pending INTEGER NOT NULL,
  topic TEXT NOT NULL,
  sample_json TEXT NOT NULL,
  PRIMARY KEY (project_id, node_id, detector, model, pending)
);
CREATE INDEX review_learning_topic ON review_learning (topic, pending);
