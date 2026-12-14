import { reviewGeometrySchema } from "./review-geometry";
import { z } from "zod";
export const reverseSourceSchema=z.object({
  id:z.string().regex(/^[a-f0-9]{64}$/), start:z.number().finite().nonnegative().max(180), end:z.number().finite().positive().max(180),
}).refine(part=>part.end>part.start,"片段终点必须晚于起点");
export type ReverseSource=z.output<typeof reverseSourceSchema>;

// 原片播放时间（不是项目帧号，也不声称是解码器的精确帧 PTS）。
export const roiFormat = "原画面左上角为原点，roi 依次为左、上、宽、高，均为 0–1 的比例，second 为原片秒数。drawing 为精确标记，point 是点，stroke 的末点是箭头指向，frame 是整帧。";
export const sourceMarkSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  second: z.number().finite().nonnegative().max(180),
  basis: z.enum(["media", "timeline"]),
  drawing: z.union([
    z.object({kind:z.literal("point"), x:z.number().min(0).max(1), y:z.number().min(0).max(1)}),
    z.object({kind:z.literal("frame")}),
    reviewGeometrySchema,
  ]).optional(),
  roi: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().positive().max(1), z.number().positive().max(1)])
    .refine(([x,y,w,h])=>x+w<=1 && y+h<=1).optional(),
});
