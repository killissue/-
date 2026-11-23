CREATE TABLE lci_events (
  id TEXT PRIMARY KEY NOT NULL,
  run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('tool_started', 'tool_finished')),
  at TEXT NOT NULL,
  payload_json TEXT NOT NULL
);
CREATE INDEX lci_events_run_at_idx ON lci_events (run_id, at, id);
