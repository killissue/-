import { z } from "zod";

export const designResourceIdSchema = z.string().trim().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/);
export const annotationDesignResourceIdsSchema = z.array(designResourceIdSchema);
export const annotationDesignResourcesSchema = z.array(z.object({
  id: designResourceIdSchema,
  title: z.string().trim().min(1),
}));

export type AnnotationDesignResource = z.infer<typeof annotationDesignResourcesSchema>[number];

export function designResourceHref(id: string): string {
  return "/?module=capabilities&resource=design&exact=1&asset=" + encodeURIComponent(id);
}
