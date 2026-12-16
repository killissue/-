ALTER TABLE annotations ADD COLUMN design_paper_json TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE annotation_comments ADD COLUMN design_paper_json TEXT NOT NULL DEFAULT '';
