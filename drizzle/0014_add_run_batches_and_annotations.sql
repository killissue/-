ALTER TABLE `runs` ADD COLUMN `batches_json` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
CREATE TABLE `annotations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL REFERENCES `projects`(`id`),
	`run_id` integer NOT NULL REFERENCES `runs`(`id`),
	`batch_id` text,
	`output_label` text DEFAULT '' NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT 'problem' NOT NULL,
	`text` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`addressed_at` integer,
	`resolved_at` integer,
	`created_at` integer NOT NULL
);
