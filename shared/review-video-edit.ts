import { z } from "zod";

export const maxReviewClips = 64;
export const reviewUploadChunk = 4 * 1024 * 1024;
export const maxReviewUpload = 512 * 1024 * 1024;
export const reviewEditId = z.uuid();
export const reviewEditRunId = z.number().int().positive();
export const reviewEditFps = z.number().int().min(1).max(120);
export const reviewEditReference = z.string().max(1024).refine(value =>
  /^(?:deliverables|viz3d-run)\/.+\.(?:mp4|webm|mov|m4v)$/i.test(value) &&
  !/[\\?#\u0000-\u001f]/u.test(value) &&
  value.split("/").every(part => part && part !== "." && part !== ".."),
);
export const reviewEditAsset = z.object({
  batch_id: z.string().min(1).max(120),
  ref: reviewEditReference,
});
const sourceSchema = z.discriminatedUnion("kind", [
  reviewEditAsset.extend({ kind: z.literal("asset") }),
  z.object({ kind: z.literal("upload"), id: reviewEditId, name: z.string().trim().min(1).max(180),
    size: z.number().int().min(1).max(maxReviewUpload) }),
]);
export const reviewEditClip = z.object({
  source: sourceSchema,
  start: z.number().int().nonnegative().max(864000),
  end: z.number().int().positive().max(864000),
}).refine(clip => clip.start < clip.end, "片段出点须晚于入点");
export const reviewEditRequest = z.object({
  edit_id: reviewEditId,
  run_id: reviewEditRunId,
  base: reviewEditAsset,
  fps: reviewEditFps,
  clips: z.array(reviewEditClip).min(1).max(maxReviewClips),
  audio_only: z.literal(true).optional(),
}).refine(value => value.clips.reduce((sum, clip) => sum + clip.end - clip.start, 0) <= value.fps * 7200,
  "剪辑成片最长两小时");
export const reviewEditOrigin = reviewEditAsset.extend({ run_id: reviewEditRunId });
export type ReviewEditInput = z.infer<typeof reviewEditRequest>;
export type ReviewEditAsset = z.infer<typeof reviewEditAsset>;
export type ReviewEditClip = z.infer<typeof reviewEditClip>;

export function reviewEditOutput(id: string) {
  return `deliverables/review-edit-${id}/cut.mp4`;
}

// An edit uses boundaries on the chosen output timebase. Omit a last,
// incomplete frame for a tighter boundary when the source has a fractional rate.
export function reviewEditFrames(seconds: number, fps: number) {
  return Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds * fps + .001) : 0;
}

// Both the playhead and thumbnails sample the frame visible at this boundary.
export function reviewEditSampleTime(frame:number,fps:number) {
  return frame/fps;
}

export type ReviewEditRange = { start: number; end: number };

export function reviewClipLength(clip: ReviewEditRange) {
  return clip.end - clip.start;
}

export function projectReviewEditRange(range: ReviewEditRange, clip: ReviewEditRange & { offset: number }): ReviewEditRange | null {
  const start = Math.max(range.start, clip.start);
  const end = Math.min(range.end, clip.end);
  return start < end ? { start: clip.offset + start - clip.start, end: clip.offset + end - clip.start } : null;
}

// Selection coordinates are on the edited timeline; clip coordinates
// always remain on their individual source videos.
export function sliceReviewClips<T extends ReviewEditRange>(clips: readonly T[], range: ReviewEditRange): T[] {
  let offset = 0;
  const kept: T[] = [];
  for (const clip of clips) {
    const length = reviewClipLength(clip);
    const start = Math.max(0, range.start - offset);
    const end = Math.min(length, range.end - offset);
    if (start < end) {
      kept.push(start === 0 && end === length ? clip : { ...clip, start: clip.start+start, end: clip.start+end });
    }
    offset += length;
    if (offset >= range.end) break;
  }
  return kept;
}

export function spliceReviewClips<T extends ReviewEditRange>(
  clips: readonly T[], range: ReviewEditRange, replacement: readonly T[] = [],
): T[] {
  const total = clips.reduce((frames, clip) => frames+reviewClipLength(clip), 0);
  return [...sliceReviewClips(clips, { start: 0, end: range.start }), ...replacement,
    ...sliceReviewClips(clips, { start: range.end, end: total })];
}
