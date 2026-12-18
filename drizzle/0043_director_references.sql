ALTER TABLE scenes ADD COLUMN director_reference_json TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE scenes ADD COLUMN director_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE annotations ADD COLUMN director_reference_json TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE annotation_comments ADD COLUMN director_reference_json TEXT NOT NULL DEFAULT '';
