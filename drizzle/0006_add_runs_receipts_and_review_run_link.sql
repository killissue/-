CREATE TABLE runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  task_pack_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  claimed_by TEXT NOT NULL DEFAULT '',
  claimed_at INTEGER,
  started_at INTEGER,
  finished_at INTEGER,
  summary TEXT NOT NULL DEFAULT '',
  outputs_json TEXT NOT NULL DEFAULT '[]',
  check_results_json TEXT NOT NULL DEFAULT '[]',
  failure_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE execution_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  moment TEXT NOT NULL,
  executed_by TEXT NOT NULL DEFAULT 'ai',
  note TEXT NOT NULL DEFAULT '',
  verified TEXT NOT NULL DEFAULT 'unverified',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE reviews ADD COLUMN run_id INTEGER REFERENCES runs(id);
