import { z } from "zod";

const positive = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const ref = z.string().min(1).max(1024);
const point = z.union([
  z.object({frame:z.number().int().min(0).max(10_000_000)}).strict(),
  z.object({seconds:z.number().min(0).max(86_400)}).strict(),
  z.object({address:z.string().min(1).max(180)}).strict(),
]);
export const framePreviewRequest = z.object({
  source:z.discriminatedUnion("kind", [
    z.object({kind:z.literal("video"), run_id:positive, batch_id:ref.max(100), ref}).strict(),
    z.object({kind:z.literal("sketch"), project_id:positive, sketch_id:z.string().regex(/^[a-z0-9_-]{1,80}$/i), revision:positive.optional()}).strict(),
  ]),
  at:point,
  radius:z.number().int().min(0).max(6).default(0),
}).strict();

export type FramePreviewInput = z.input<typeof framePreviewRequest>;
export type FramePreview = {
  source:"video"|"sketch";
  label:string;
  version:string;
  timelineKey:string;
  fps:number;
  center:number;
  scene:string;
  stills:{frame:number;seconds:number;image:string}[];
};
export function framePreviewWindow(center:number,radius:number,start:number,end:number) {
  if (!Number.isSafeInteger(center) || center < start || center >= end) throw new Error("指定帧不在当前镜头的可预览范围内");
  const low=Math.max(start,center-radius), high=Math.min(end-1,center+radius);
  return Array.from({length:high-low+1},(_,i)=>low+i);
}
export function canCompareFramePreviews(before:FramePreview, after:FramePreview) {
  return before.source===after.source && before.timelineKey===after.timelineKey && before.center===after.center &&
    before.stills.length===after.stills.length && before.stills.every((still,i)=>still.frame===after.stills[i]?.frame);
}
