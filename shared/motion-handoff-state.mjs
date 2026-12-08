// Shared by the workbench and the Node handoff CLI.
export function motionHandoff(step, steps) {
  if (!step.motion_step_key) return undefined;
  const source = steps.find(other => other.key === step.motion_step_key);
  const input = source?.status === "completed" ? source.motion_contacts ?? null : null;
  /** @type {"blocked" | "ready" | "stale" | "applied"} */
  const state = !input ? "blocked" : step.contact_input_key && step.contact_input_key !== input.timing_key ? "stale"
    : step.status === "completed" && step.contact_input_key === input.timing_key ? "applied" : "ready";
  return { goal_key: step.key, source_key: step.motion_step_key, state, input };
}
