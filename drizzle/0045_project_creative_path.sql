ALTER TABLE projects ADD COLUMN creative_path_json TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN creative_path_started INTEGER NOT NULL DEFAULT 0;
