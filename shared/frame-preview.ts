import { z } from "zod";
import type {loopDiagnosticsSchema} from "./shot-technical-plan";

const positive = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const ref = z.string().min(1).max(1024);
const point = z.union([
  z.object({frame:z.number().int().min(0).max(10_000_000)}).strict(),
  z.object({seconds:z.number().min(0).max(86_400)}).strict(),
  z.object({address:z.string().min(1).max(180)}).strict(),
]);
export const frameSheetSchema=z.strictObject({
  count:z.number().int().min(2).max(8).optional(),
  frames:z.array(z.number().int().nonnegative().max(10_000_000)).min(2).max(8).optional(),
  width:z.union([z.literal(320),z.literal(640)]).default(320),
}).refine(x=>!(x.count!==undefined&&x.frames!==undefined),"抽样数量和指定帧二选一");
export type FrameSheet=z.output<typeof frameSheetSchema>;
export const framePreviewRequest = z.object({
  source:z.discriminatedUnion("kind", [
    z.object({kind:z.literal("video"), run_id:positive, batch_id:ref.max(100), ref}).strict(),
    z.object({kind:z.literal("sketch"), project_id:positive, sketch_id:z.string().regex(/^[a-z0-9_-]{1,80}$/i), revision:positive.optional()}).strict(),
  ]),
  at:point,
  length:z.number().int().min(1).max(360).optional(),
  radius:z.number().int().min(0).max(6).default(0),
  loop_check:z.literal(true).optional().describe("仅视频：对所定位的完整冻结镜头计算循环接缝，不比较很短的证据帧区间。"),
  sheet:frameSheetSchema.optional().describe("同一冻结镜头的离散证据帧：均匀抽样默认6张，或指定2–8帧；320px手机宽度"),
}).strict().refine(v=>v.length===undefined||v.radius===0,"区间与前后取样不能同时使用")
  .refine(v=>!v.sheet||(v.length===undefined&&v.radius===0),"离散抽样不能和连续区间或半径同时使用")
  .refine(v=>!v.loop_check||v.source.kind==="video","循环量尺当前针对已登记视频的完整镜头");

export type FramePreviewInput = z.input<typeof framePreviewRequest>;
export type FramePreview = {
  source:"video"|"sketch";
  label:string;
  version:string;
  timelineKey:string;
  fps:number;
  center:number;
  scene:string;
  preview_width?:320|640;
  loop_diagnostics?:z.output<typeof loopDiagnosticsSchema>;
  stills:{frame:number;seconds:number;image:string}[];
};
export function framePreviewWindow(center:number,radius:number,start:number,end:number) {
  if (!Number.isSafeInteger(center) || center < start || center >= end) throw new Error("指定帧不在当前镜头的可预览范围内");
  const low=Math.max(start,center-radius), high=Math.min(end-1,center+radius);
  return Array.from({length:high-low+1},(_,i)=>low+i);
}
export function canCompareFramePreviews(before:FramePreview, after:FramePreview) {
  return before.source===after.source && before.timelineKey===after.timelineKey && before.center===after.center && before.preview_width===after.preview_width &&
    before.stills.length===after.stills.length && before.stills.every((still,i)=>still.frame===after.stills[i]?.frame);
}

// Interval requests must be exact. Never silently shorten one side of a comparison.
export function requestedFrames(center:number,radius:number,start:number,end:number,fps:number,length?:number,sheet?:FrameSheet) {
  if(sheet){
    if(!Number.isSafeInteger(center)||center<start||center>=end)throw Error("指定帧不在当前镜头的可预览范围内");
    if(sheet.frames){
      if(sheet.frames.some((f,i)=>f<start||f>=end||(i>0&&f<=sheet.frames![i-1]!)))throw Error("离散证据帧须严格递增、不重复并属于同一冻结镜头");
      return sheet.frames;
    }
    const count=Math.min(sheet.count??6,end-start);
    if(count<2)throw Error("至少需要两个有效帧才能生成离散证据图组");
    return Array.from({length:count},(_,i)=>start+Math.round(i*(end-start-1)/(count-1)));
  }
  if(length===undefined) return framePreviewWindow(center,radius,start,end);
  if(!Number.isSafeInteger(center)||!Number.isSafeInteger(length)||length<1||
     length>fps*3||length>360||center<start||center+length>end)
    throw new Error("区间必须在同一有效片段内，最长 3 秒");
  return Array.from({length},(_,i)=>center+i);
}
