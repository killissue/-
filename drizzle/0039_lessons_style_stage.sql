ALTER TABLE lessons ADD COLUMN style_stage text CHECK (
  style_stage IS NULL OR style_stage IN ('script', 'visual', 'direction', 'production')
);
ALTER TABLE lessons ADD COLUMN reverse_case_id integer;
CREATE INDEX lessons_style_stage_status_idx ON lessons (style_stage, status);
ALTER TABLE projects ADD COLUMN stage_style_json text NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN project_mode text NOT NULL DEFAULT 'production'
  CHECK (project_mode IN ('production', 'reverse'));
