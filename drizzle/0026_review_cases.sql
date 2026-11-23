CREATE TABLE review_cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  project_id INTEGER,
  fingerprint TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  record_json TEXT NOT NULL
);
CREATE INDEX review_cases_by_status ON review_cases(status, kind);
CREATE INDEX review_cases_by_fingerprint ON review_cases(fingerprint);
CREATE INDEX review_cases_by_updated_at ON review_cases(updated_at, id);
