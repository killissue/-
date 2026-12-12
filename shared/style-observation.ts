import {z} from "zod";
import {sourceMarkSchema} from "./reverse-engineering";

export const fixedRegionSchema=z.strictObject({
  roi:sourceMarkSchema.shape.roi.unwrap(),
  first_frame:z.number().int().nonnegative(),
  end_frame:z.number().int().positive(),
}).refine(r=>r.end_frame>r.first_frame+1,"固定区域至少需要两帧");

const frame=z.number().int().nonnegative();
export const styleObservationSchema=z.object({
  frames:frame.positive(), peak_frame:frame.nullable(), peak_change:z.number().min(0).max(1),
  quiet_tail_ms:z.number().nonnegative(),
  region:z.object({
    changed_frames:frame, first_changed:z.array(frame).max(12), max_difference:z.number().min(0).max(1),
  }).optional(),
});
export type FixedRegion=z.infer<typeof fixedRegionSchema>;
export type StyleObservation=z.infer<typeof styleObservationSchema>;
