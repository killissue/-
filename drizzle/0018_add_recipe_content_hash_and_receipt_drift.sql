ALTER TABLE `recipes3d` ADD COLUMN `content_hash` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `execution_receipts` ADD COLUMN `evidence_drift` integer DEFAULT 0 NOT NULL;
