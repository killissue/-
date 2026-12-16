import { z } from "zod";

const id=z.string().regex(/^[a-z0-9_-]{1,80}$/i);
const revision=z.number().int().positive();
export const designPaperRevisionSchema=z.object({sketch_id:id, design_revision:revision});
export const annotationPaperPointerSchema=designPaperRevisionSchema.extend({
  motion:z.object({shape_id:id,end_id:id}).optional(),
});
export const annotationPaperSchema=designPaperRevisionSchema.extend({
  title:z.string().trim().min(1).max(80),
  motion:z.object({
    shape_id:id,end_id:id,name:z.string().trim().min(1).max(80),
    start:z.number().int().nonnegative(),end:z.number().int().positive(),fps:z.number().int().min(1).max(120),
  }).refine(m=>m.end>m.start).optional(),
});
export type AnnotationPaper=z.infer<typeof annotationPaperSchema>;
export type AnnotationPaperPointer=z.infer<typeof annotationPaperPointerSchema>;
export function paperPointer(paper:AnnotationPaper):AnnotationPaperPointer {
  const {sketch_id,design_revision,motion}=paper;
  return {sketch_id,design_revision,...(motion?{motion:{shape_id:motion.shape_id,end_id:motion.end_id}}:{})};
}
export function parsedAnnotationPaper(json:string) {
  try {return annotationPaperSchema.safeParse(JSON.parse(json)).data;}
  catch {return undefined;}
}
