ALTER TABLE annotations ADD COLUMN anchor_json TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE annotation_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  annotation_id INTEGER NOT NULL REFERENCES annotations(id) ON DELETE CASCADE,
  author TEXT NOT NULL,
  body TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'note',
  req_version INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX annotation_comments_annotation ON annotation_comments(annotation_id, id);
