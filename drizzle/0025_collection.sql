CREATE TABLE collection_entries (
  id TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL,
  record_json TEXT NOT NULL
);
CREATE INDEX collection_by_created_at ON collection_entries(created_at, id);
