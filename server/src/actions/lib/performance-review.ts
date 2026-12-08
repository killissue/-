import { performanceFields, performanceHandoffSchema, readPerformanceHandoff } from "../../../../shared/performance-handoff";
import { parseTimeline } from "../../../../shared/review-timeline";
import { asRecord } from "./parse";
import { parseCarry } from "./scene";

type CurrentScene = { id: number; slug: string; intent: string; motion: string; carryJson: string };

export function comparePerformance(plan: Record<string, unknown>, current?: Pick<CurrentScene,"intent"|"motion"|"carryJson">) {
  const frozen = performanceHandoffSchema.safeParse(plan.performance_handoff).data;
  if (!frozen) return;
  const carry = parseCarry(current?.carryJson);
  const live = current && carry.performance_handoff ? readPerformanceHandoff(current.intent,current.motion,carry.out) : undefined;
  const changed = performanceFields.filter(key => frozen[key] !== live?.[key]);
  return { frozen, live, changed, status: !live ? "removed" as const : changed.length ? "changed" as const : "same" as const };
}

export function performanceBoundaries(taskPackJson: string, current: CurrentScene[]) {
  let raw: unknown;
  try { raw = JSON.parse(taskPackJson); } catch { return []; }
  const plans = asRecord(raw)?.scenes;
  if (!Array.isArray(plans)) return [];
  const bySlug = new Map(current.map(row => [row.slug,row]));
  const {scenes} = parseTimeline(taskPackJson);
  const indexes = new Map(scenes.map((scene,i) => [scene.id,i]));
  return plans.flatMap(value => {
    const plan=asRecord(value);
    if (!plan || typeof plan.id !== "string") return [];
    const i = indexes.get(plan.id);
    if (i === undefined) return [];
    const from = scenes[i], to = scenes[i+1];
    if (!from || !to || from.dur <= 0 || to.dur <= 0) return [];
    const found = bySlug.get(plan.id);
    const diff=comparePerformance(plan, typeof plan.performance_scene_id !== "number" || found?.id === plan.performance_scene_id ? found : undefined);
    if (!diff?.changed.includes("next_link")) return [];
    return [{from:from.id,to:to.id,from_title:from.title.slice(0,120),to_title:to.title.slice(0,120),
      frame:to.start, previous:diff.frozen.next_link, current:diff.live?.next_link ?? null}];
  });
}
