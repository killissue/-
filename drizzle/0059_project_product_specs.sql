CREATE TABLE `project_product_specs` (
  `project_id` integer PRIMARY KEY NOT NULL REFERENCES `projects`(`id`) ON DELETE CASCADE,
  `revision` integer NOT NULL CHECK (`revision` > 0),
  `spec_json` text NOT NULL CHECK (json_valid(`spec_json`)),
  `artifacts_json` text CHECK (`artifacts_json` IS NULL OR json_valid(`artifacts_json`))
);
