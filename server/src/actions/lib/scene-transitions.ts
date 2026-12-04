import { z } from "../../../../runtime/actions";
import { transitionResourceSchema } from "../../../../shared/script-transitions";

export const storedSceneTransitionSchema = z.object({
  to_scene_id: z.number().int().positive(),
  revision: z.uuid(),
  resource: transitionResourceSchema,
});
const storedSceneTransitions = z.array(storedSceneTransitionSchema)
  .refine(rows => new Set(rows.map(row => row.to_scene_id)).size === rows.length);
type StoredSceneTransition = z.infer<typeof storedSceneTransitionSchema>;

export function sceneTransitionsFromBackup(value: unknown) {
  return storedSceneTransitions.safeParse(value).data ?? [];
}

export function parseSceneTransitions(raw: string) {
  try { return sceneTransitionsFromBackup(JSON.parse(raw)?.scene_transitions); }
  catch { return []; }
}

export function carryWithSceneTransitions(carry: object, transitions: StoredSceneTransition[]) {
  return JSON.stringify(transitions.length ? { ...carry, scene_transitions: transitions } : carry);
}
