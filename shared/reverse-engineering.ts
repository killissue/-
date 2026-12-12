import { z } from "zod";
export const reverseSourceSchema=z.object({
  id:z.string().regex(/^[a-f0-9]{64}$/), start:z.number().finite().nonnegative().max(180), end:z.number().finite().positive().max(180),
}).refine(part=>part.end>part.start,"片段终点必须晚于起点");
export type ReverseSource=z.output<typeof reverseSourceSchema>;

// 原片播放时间（不是项目帧号，也不声称是解码器的精确帧 PTS）。
export const sourceMarkSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  second: z.number().finite().nonnegative().max(180),
  basis: z.enum(["media", "timeline"]),
  roi: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().positive().max(1), z.number().positive().max(1)])
    .refine(([x,y,w,h])=>x+w<=1 && y+h<=1).optional(),
});
