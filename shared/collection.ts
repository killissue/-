import { z } from "zod";
import { sketchAspectSchema, sketchShapeSchema } from "./design-sketch";
import { motionAnalysisSchema } from "./motion-reference";

export const collectionId = z.uuid();
export const collectionKind = z.enum(["video", "image", "shapes"]);
export const collectionMediaKey = /^[a-f0-9]{64}\.(?:mp4|webm|ogv|mov|m4v|png|jpg|webp|avif|gif)$/;
export const collectionFields = z.object({
  title: z.string().trim().min(1).max(120),
  tags: z.array(z.string().trim().min(1).max(24)).max(12),
  note: z.string().trim().max(2000),
});
const frame = z.number().int().nonnegative();
const source = z.object({project_id:z.number().int().positive(),project_name:z.string().max(200)});
export const collectedShapes = z.object({
  aspect:sketchAspectSchema, frame, sketch_id:z.string().regex(/^[a-z0-9_-]{1,80}$/i),
  shapes:z.array(sketchShapeSchema).min(1).max(36),
}).refine(item=>new Set(item.shapes.map(shape=>shape.id)).size===item.shapes.length, "元素标识重复");
const media = z.object({
  file:z.string().regex(collectionMediaKey), bytes:z.number().int().positive(), run_id:z.number().int().positive(),
  batch_id:z.string().min(1).max(160), label:z.string().max(300), offset:z.number().min(0),
});
const base = collectionFields.extend({id:collectionId,created_at:z.iso.datetime(),source});
const video = base.extend({kind:z.literal("video"),media});
const image = base.extend({kind:z.literal("image"),media});
const shapes = base.extend({kind:z.literal("shapes"),design:collectedShapes});
export const collectionEntry = z.discriminatedUnion("kind",[
  video.extend({motion:motionAnalysisSchema.optional()}), image, shapes,
]);
export const collectionEntryView = z.discriminatedUnion("kind",[
  video.extend({available:z.boolean(), motion_ready:z.boolean()}),
  image.extend({available:z.boolean()}),
  shapes.extend({available:z.boolean()}),
]);
export type CollectionEntry = z.infer<typeof collectionEntry>;
export type CollectionView = z.infer<typeof collectionEntryView>;
export type CollectionFields = z.infer<typeof collectionFields>;

export function mediaCollectionFormat(ref:string) {
  const extension = /\.(mp4|webm|ogv|mov|m4v|png|jpe?g|webp|avif|gif)$/i.exec(ref)?.[1]?.toLowerCase();
  if (!extension) return undefined;
  return {extension:extension==="jpeg" ? "jpg" : extension,
    kind:/^(mp4|webm|ogv|mov|m4v)$/.test(extension) ? "video" as const : "image" as const};
}
