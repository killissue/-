ALTER TABLE `projects` ADD COLUMN `fps` integer DEFAULT 30 NOT NULL;
--> statement-breakpoint
ALTER TABLE `scenes` ADD COLUMN `slug` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `scenes` ADD COLUMN `dur_frames` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `scenes` ADD COLUMN `layers_json` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE `scenes` ADD COLUMN `marks_json` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE `scenes` ADD COLUMN `cues_json` text DEFAULT '[]' NOT NULL;
