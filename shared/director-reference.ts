import { z } from "zod";
import { evaluateStoryStage, storyStageGestureSchema, storyStageKindSchema, storyStageModelSchema, type StoryStage } from "./story-stage";

const id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/i);
const vec = z.tuple([z.number(), z.number(), z.number()]);

export const directorReferencePointerSchema = z.strictObject({
  revision: z.number().int().positive(),
  time: z.number().min(0).max(120),
  object_id: id.optional(),
});
export type DirectorReferencePointer = z.infer<typeof directorReferencePointerSchema>;

export const directorReferenceSchema = directorReferencePointerSchema.extend({
  title: z.string().trim().min(1).max(100),
  camera: z.strictObject({ position: vec, target: vec, fov: z.number().min(15).max(85) }),
  object: z.strictObject({
    id, name: z.string().trim().min(1).max(100), kind: storyStageKindSchema,
    position: vec, rotation: vec, scale:vec.optional(), model:storyStageModelSchema.optional(), gesture: storyStageGestureSchema.optional(),
    cue: z.string().trim().max(160).optional(),
  }).optional(),
}).refine(ref => !ref.object || (ref.object.kind==="model")===!!ref.object.model,{message:"导演数据模型原件不完整"}).refine(ref => ref.object_id === ref.object?.id, { message: "导演数据对象与来源不匹配" });
export type DirectorReference = z.infer<typeof directorReferenceSchema>;
export const directorNoteSchema = z.string().trim().max(2000);

export function parsedDirectorReference(raw: string): DirectorReference | undefined {
  try { return directorReferenceSchema.safeParse(JSON.parse(raw)).data; }
  catch { return undefined; }
}

export function sameDirectorSource(ref: DirectorReference, source: DirectorReferencePointer) {
  return ref.revision === source.revision && ref.time === source.time && ref.object_id === source.object_id;
}

/** A source time is in rehearsal seconds, never in final-review frames. */
export function snapshotDirectorReference(stage: StoryStage, pointer: DirectorReferencePointer): DirectorReference {
  if (pointer.time > stage.duration) throw new Error("该时间超出已保存的剧情影棚时长");
  const sampled = evaluateStoryStage(stage, pointer.time);
  const object = pointer.object_id ? sampled.objects.find(item => item.id === pointer.object_id) : undefined;
  if (pointer.object_id && !object) throw new Error("已保存的剧情影棚里没有该对象");
  const cue = object && stage.objects.find(item => item.id === object.id)?.keys.find(key => key.time === pointer.time)?.cue;
  return directorReferenceSchema.parse({
    ...pointer, title: stage.title, camera: sampled.camera,
    ...(object && { object: {
      id: object.id, name: object.name, kind: object.kind, position: object.position, rotation: object.rotation,
      ...(object.kind === "actor" && { gesture: object.gesture }),
      ...(object.model&&{model:object.model,scale:object.scale}),
      ...(cue && { cue }),
    } }),
  });
}
