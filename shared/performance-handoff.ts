import { z } from "zod";

export const performanceTextLimit = 500;
export const performanceHandoffSchema = z.object({
  audience_reads: z.string().trim().min(1).max(performanceTextLimit),
  visible_beat: z.string().trim().min(1).max(performanceTextLimit),
  next_link: z.string().trim().min(1).max(300),
});
export const performanceFields = ["audience_reads", "visible_beat", "next_link"] as const;
export type PerformanceHandoff = z.infer<typeof performanceHandoffSchema>;

export function readPerformanceHandoff(audienceReads: string, visibleBeat: string, nextLink: string) {
  return performanceHandoffSchema.safeParse({
    audience_reads: audienceReads,
    visible_beat: visibleBeat,
    next_link: nextLink,
  }).data;
}
