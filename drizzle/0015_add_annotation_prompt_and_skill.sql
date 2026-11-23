ALTER TABLE `annotations` ADD COLUMN `prompt` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `annotations` ADD COLUMN `skill_id` text DEFAULT '' NOT NULL;
