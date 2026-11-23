ALTER TABLE `annotations` ADD COLUMN `req_version` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `annotations` ADD COLUMN `handled_req_version` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `annotations` SET `handled_req_version` = 1 WHERE `status` IN ('addressed', 'resolved');
