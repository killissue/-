CREATE TABLE creative_path_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  name TEXT NOT NULL,
  board_json TEXT NOT NULL
);
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN creative_path_group_id INTEGER REFERENCES creative_path_groups(id) ON DELETE SET NULL;
--> statement-breakpoint
INSERT INTO creative_path_groups(id,name,board_json)
  SELECT id,name,creative_path_json FROM projects WHERE creative_path_json <> '' AND project_mode = 'production';
--> statement-breakpoint
UPDATE projects SET creative_path_group_id=id WHERE creative_path_json <> '' AND project_mode = 'production';
--> statement-breakpoint
CREATE UNIQUE INDEX creative_path_group_role_unique ON projects (creative_path_group_id,project_mode);
