CREATE TABLE text_review_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  state_json TEXT NOT NULL
);
CREATE INDEX text_review_notes_by_project ON text_review_notes(project_id, id);
