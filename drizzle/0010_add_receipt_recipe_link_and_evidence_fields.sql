ALTER TABLE `execution_receipts` ADD COLUMN `recipe_id` integer;
--> statement-breakpoint
ALTER TABLE `execution_receipts` ADD COLUMN `outputs_json` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE `execution_receipts` ADD COLUMN `tool_chain` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `execution_receipts` ADD COLUMN `executor_text` text DEFAULT '' NOT NULL;
