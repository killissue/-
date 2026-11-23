CREATE TABLE `color_schemes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL REFERENCES `projects`(`id`),
	`seed` text NOT NULL,
	`variant` text DEFAULT '' NOT NULL,
	`light_json` text DEFAULT '{}' NOT NULL,
	`dark_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL
);
