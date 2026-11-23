CREATE TABLE intent_contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  project_id INTEGER NOT NULL,
  target TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  record_json TEXT NOT NULL
);
CREATE INDEX intent_contracts_by_target ON intent_contracts(project_id, target, status);
CREATE TABLE change_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  project_id INTEGER NOT NULL,
  run_id INTEGER,
  intent_id INTEGER,
  status TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  record_json TEXT NOT NULL
);
CREATE INDEX change_requests_by_run ON change_requests(run_id, status);
CREATE INDEX change_requests_by_intent ON change_requests(intent_id, status);
