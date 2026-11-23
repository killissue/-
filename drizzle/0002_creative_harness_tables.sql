DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  goal TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE project_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  version_no INTEGER NOT NULL,
  script TEXT NOT NULL,
  change_reason TEXT NOT NULL,
  source_version_no INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE scenes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  intent TEXT NOT NULL DEFAULT '',
  style TEXT NOT NULL DEFAULT '',
  camera TEXT NOT NULL DEFAULT '',
  motion TEXT NOT NULL DEFAULT '',
  material TEXT NOT NULL DEFAULT '',
  sound TEXT NOT NULL DEFAULT '',
  keep TEXT NOT NULL DEFAULT '',
  avoid TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE capabilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL DEFAULT '',
  repo_url TEXT NOT NULL DEFAULT '',
  license TEXT NOT NULL DEFAULT '',
  attribution TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT '',
  interfaces_json TEXT NOT NULL DEFAULT '[]',
  inputs TEXT NOT NULL DEFAULT '',
  outputs TEXT NOT NULL DEFAULT '',
  checks_json TEXT NOT NULL DEFAULT '[]',
  triggers_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'registered-manual',
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  scene_label TEXT NOT NULL,
  moment TEXT NOT NULL DEFAULT '',
  score_visual REAL NOT NULL,
  score_expression REAL NOT NULL,
  score_engineering REAL NOT NULL,
  problem TEXT NOT NULL,
  change_needed TEXT NOT NULL,
  keep TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule TEXT NOT NULL,
  why TEXT NOT NULL,
  check_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'candidate',
  fail_reason TEXT NOT NULL DEFAULT '',
  source_project TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
