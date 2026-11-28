ALTER TABLE annotations ADD COLUMN design_resources_json TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE annotation_comments ADD COLUMN design_resources_json TEXT NOT NULL DEFAULT '[]';
