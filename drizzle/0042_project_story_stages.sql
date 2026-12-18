CREATE TABLE `project_story_stages` (
  `project_id` integer PRIMARY KEY NOT NULL REFERENCES `projects`(`id`) ON DELETE CASCADE,
  `revision` integer NOT NULL CHECK (`revision` > 0),
  `stage_json` text NOT NULL CHECK (json_valid(`stage_json`))
);
