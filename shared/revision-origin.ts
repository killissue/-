import { z } from "zod";

const id = z.number().int().positive();
const localVideo = z.string().max(1024).regex(/^deliverables\/.+\.(?:mp4|webm)$/i);
export const revisionOriginSchema = z.object({
  run_id: id,
  source_run_id: id,
  source_batch_id: z.string().min(1).max(100),
  annotation_id: id,
  req_version: id,
  source_ref: localVideo,
  source_sha256: z.string().regex(/^[a-f\d]{64}$/),
  output_sha256: z.string().regex(/^[a-f\d]{64}$/),
  fps: id,
  source_frames: id,
  insert_at: z.number().int().nonnegative(),
  insert_frames: z.number().int().nonnegative(),
}).refine(value => value.source_run_id < value.run_id && value.insert_at < value.source_frames,
  "原片或插入位置与修订任务不匹配");

export const revisionOriginRequest = z.object({
  run_id: z.coerce.number().int().positive(),
  batch_id: z.string().min(1).max(100),
  ref: localVideo,
});

export type RevisionOrigin = z.infer<typeof revisionOriginSchema> & { source_label: string };

export function revisionOriginFrame(frame: number, origin: Pick<RevisionOrigin, "insert_at" | "insert_frames">) {
  if (frame < origin.insert_at) return { frame, held: false };
  if (frame < origin.insert_at + origin.insert_frames) return { frame: Math.max(0, origin.insert_at - 1), held: true };
  return { frame: frame - origin.insert_frames, held: false };
}
