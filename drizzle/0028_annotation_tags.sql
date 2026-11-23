CREATE TABLE annotation_tags (
  annotation_id INTEGER PRIMARY KEY NOT NULL REFERENCES annotations(id) ON DELETE CASCADE,
  tags_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
