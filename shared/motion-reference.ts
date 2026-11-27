import { z } from "zod";

export const motionFps = 24;
export const motionMaxSeconds = 12;
export const motionKinds = {
  onset: "变化开始候选",
  peak: "变化峰值",
  rebound: "回弹候选",
  settle: "变化减弱候选",
} as const;
export const motionRegion = z.tuple([
  z.number().min(0).max(95), z.number().min(0).max(95),
  z.number().min(5).max(100), z.number().min(5).max(100),
]).refine(([x, y, w, h]) => x + w <= 100.00001 && y + h <= 100.00001, "观察框必须在画面内，宽高至少 5%");
export const motionRange = z.object({
  start: z.number().nonnegative().max(86_400),
  end: z.number().positive().max(86_400),
  region: motionRegion,
}).refine(({ start, end }) => end - start >= 0.5 && end - start <= motionMaxSeconds + 0.00001,
  "请选择 0.5–12 秒的片段");
const evidenceFrame = z.object({
  frame: z.number().int().nonnegative(),
  thumbnail: z.string().max(10_000).regex(/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/),
});
export const motionPoint = z.object({
  kind: z.enum(["onset", "peak", "rebound", "settle"]),
  frame: z.number().int().nonnegative(),
  thumbnail: z.string().max(39_000).regex(/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/),
  evidence: z.object({
    before: evidenceFrame,
    after: evidenceFrame,
    reversal: z.enum(["supported", "unconfirmed"]).optional(),
  }).optional(),
});
export const motionResultFields = z.object({
  id: z.uuid(),
  at: z.iso.datetime(),
  range: motionRange,
  frames: z.number().int().min(3).max(motionFps * motionMaxSeconds),
  aspect: z.number().positive().max(40),
  points: z.array(motionPoint).max(4),
});
export const motionAnalysisSchema = motionResultFields.refine(result =>
  new Set(result.points.map(point => point.kind)).size === result.points.length &&
  result.points.every((point, i) => point.frame < result.frames && (!i || point.frame >= result.points[i - 1]!.frame) &&
    (!point.evidence || (point.evidence.before.frame <= point.frame && point.evidence.after.frame >= point.frame &&
      point.evidence.after.frame < result.frames && (!point.evidence.reversal || point.kind === "rebound")))),
"动作标记超出片段或顺序无效");
export const targetStartFrame = z.number().int().nonnegative().max(1_000_000);
export const motionReferenceSchema = z.object({
  collection_id: z.uuid(),
  title: z.string().min(1).max(120),
  analysis: motionAnalysisSchema,
  target_start_frame: targetStartFrame,
});
export type MotionAnalysis = z.infer<typeof motionAnalysisSchema>;
export type MotionReference = z.infer<typeof motionReferenceSchema>;
export type MotionRange = z.infer<typeof motionRange>;
