ALTER TABLE color_schemes ADD COLUMN palette_json TEXT NOT NULL DEFAULT '';
ALTER TABLE color_schemes ADD COLUMN is_selected INTEGER NOT NULL DEFAULT 0 CHECK (is_selected IN (0, 1));
CREATE UNIQUE INDEX color_schemes_one_selected_per_project
  ON color_schemes (project_id) WHERE is_selected = 1;
