// A timing receipt describes the mixed audio in this *particular* delivered video.
// Re-finishing an audio step cannot make an already rendered mix current.
import { motionHandoff } from "./motion-handoff-state.mjs";

/** @typedef {import("./execution").RunStep} Step */
/** @typedef {{ref:string,sha256:string,timings:{goal_key:string,timing_key:string}[]}} Receipt */
/**
 * @param {readonly Step[]} steps
 * @param {Receipt | undefined} receipt
 * @returns {{state:"none"|"stale"|"pending"|"unverified"|"current",frames:number[]}}
 */
export function contactAudioReview(steps, receipt) {
  const linked = steps.filter(s => s.motion_step_key);
  if (linked.length === 0 && !receipt) return { state: "none", frames: [] };
  const recorded = new Map((receipt?.timings ?? []).map(t => [t.goal_key, t.timing_key]));
  const handoffs = linked.map(s => motionHandoff(s, steps));
  const frames = [...new Set(handoffs.flatMap(h => h?.input?.points.map(p => p.frame) ?? []))].sort((a,b) => a-b);
  const unknown = !receipt || recorded.size !== linked.length || linked.some(s => !recorded.has(s.key));
  if (handoffs.some(h => h?.state === "stale" || (h?.input && recorded.has(h.goal_key) && recorded.get(h.goal_key) !== h.input.timing_key)))
    return { state: "stale", frames };
  if (handoffs.some(h => h?.state !== "applied")) return { state: "pending", frames };
  return { state: unknown ? "unverified" : "current", frames };
}

export function requireReusableContactAudio(run, item) {
  const receipts = run.batches.flatMap(b => b.contact_audio &&
    b.contact_audio.ref === item.ref && b.contact_audio.sha256 === item.sha256 ? [b.contact_audio] : []);
  if (!receipts.length) receipts.push(undefined);
  for (const receipt of receipts) {
    const {state} = contactAudioReview(run.steps ?? [], receipt);
    if (state === "stale") throw new Error("原音轨的动作落点已过期，不能直接沿用；请重新对齐关联音效后再合成");
    if (state === "pending") throw new Error("关联动作音效尚未按当前落点交付，不能直接沿用原音轨");
    if (state === "unverified") throw new Error("原片未登记可核验的动作音效落点，不能直接沿用；请提供已按当前落点混音的版本");
  }
  return receipts[0];
}
