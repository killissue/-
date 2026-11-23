ALTER TABLE `annotations` ADD COLUMN `origin` text DEFAULT 'live' NOT NULL;
--> statement-breakpoint
ALTER TABLE `annotations` ADD COLUMN `source_mark` text DEFAULT '' NOT NULL;
