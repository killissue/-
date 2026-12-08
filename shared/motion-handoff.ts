import { z } from "zod";
import { motionHandoff as readMotionHandoff } from "./motion-handoff-state.mjs";

export const motionStepKeySchema = z.string().regex(/^[a-z][a-z0-9._-]{0,63}$/i);
export const timingKeySchema = z.string().regex(/^[a-f0-9]{64}$/);

export const motionContactsInputSchema = z.object({
  scene_id: z.string().trim().min(1).max(160),
  source_revision: z.string().trim().min(1).max(160),
  points: z.array(z.object({
    id: motionStepKeySchema,
    frame: z.number().int().nonnegative(),
  }).strict()).min(1).max(64),
}).strict().refine(item => new Set(item.points.map(point => point.id)).size === item.points.length, "触地点标识不能重复");

export const motionContactsSchema = motionContactsInputSchema.safeExtend({
  fps: z.number().int().positive(),
  timing_key: timingKeySchema,
});

export const motionHandoffSchema = z.object({
  goal_key: motionStepKeySchema,
  source_key: motionStepKeySchema,
  state: z.enum(["blocked", "ready", "stale", "applied"]),
  input: motionContactsSchema.nullable(),
});

type ContactStep = {
  key: string;
  status: string;
  motion_step_key?: string;
  motion_contacts?: z.infer<typeof motionContactsSchema>;
  contact_input_key?: string;
};

export function motionHandoff(step: ContactStep, steps: readonly ContactStep[]): z.infer<typeof motionHandoffSchema> | undefined {
  return readMotionHandoff(step, steps);
}
