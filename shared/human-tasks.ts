import { z } from "zod";

export const humanTaskSchema = z.object({
  id: z.string(),
  kind: z.enum(["step", "batch", "annotation", "intent", "proposal"]),
  run_id: z.number().int().positive(),
  run_title: z.string(),
  title: z.string(),
  detail: z.string().optional(),
  step_key: z.string().optional(),
  batch_id: z.string().optional(),
  annotation_id: z.number().int().positive().optional(),
  at: z.string(),
});
export type HumanTask = z.infer<typeof humanTaskSchema>;
export type HumanTaskFocus = { task: HumanTask; nonce: number };
