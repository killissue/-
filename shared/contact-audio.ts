import { z } from "zod";
import { motionStepKeySchema, timingKeySchema } from "./motion-handoff";
export const contactAudioReceiptSchema = z.object({
  ref: z.string().max(2000).regex(/^deliverables\/.+\.mp4$/i),
  sha256: timingKeySchema,
  timings: z.array(z.object({goal_key: motionStepKeySchema, timing_key: timingKeySchema}).strict()).min(1).max(200),
}).strict().refine(v => new Set(v.timings.map(t => t.goal_key)).size === v.timings.length, "同一音效目标不能重复登记");
