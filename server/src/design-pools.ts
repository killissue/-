// 设计双池召回。要素来自 core 设计系统的判断标准单元（library/design-systems/core/units/standards/），
// 不再写死在代码里；内容与顺序迁自原 registry_version 2，故召回记录仍标 registry_version 2。
import { splitIntent } from "./actions/lib/visual-intent";
import { z } from "zod";
import { FREE_HYPOTHESIS_ID, poolActivationSchema, poolLabels, type RunPool } from "../../shared/design-pools";
import { type PoolRegistry, poolStandards } from "./design-standards";

type Activation = z.infer<typeof poolActivationSchema>;
type RecallRequest = Pick<Activation, "pool" | "task" | "scene_id" | "prompt_budget_chars"> & { batch_id?: string };

export function activationResponse(activation: Activation, reported = false): { activation: Activation; hint?: string } {
  const lessons = activation.lesson_reference?.items.length ?? 0;
  if (activation.elements.length || lessons) return activation.pool==="imagination" && !reported
    ? {activation,hint:`命中项仅供参考${lessons ? `，另召回 ${lessons} 条相关经验（lesson_reference）` : ""}，也可用 @free 提交自己的假设。`} : {activation};
  const label = poolLabels[activation.pool];
  if (reported) return { activation, hint: `${label}未命中，已提交结果。再次探索请用新小目标。` };
  const guidance = activation.pool === "imagination"
    ? `可提交自由假设（element_id="${FREE_HYPOTHESIS_ID}"，仍需 proposition、mechanism、expected_effect、verify、tradeoff），无假设可填 hypotheses=[]`
    : "请保持 batch_id 不变。无发现可填 findings=[]，无需虚构要素或证据";
  return { activation, hint: `${label}未命中。提交结果前可调整 task（如“检查字幕对比度”）、scene_id 或 prompt_budget_chars 后重试 activateRunPool。${guidance}。用 recordRunPoolResult 提交并在 conclusion 里说明情况。` };
}

// Exact replays always return the original snapshot, even after a result was saved.
export function existingActivation(record: RunPool | undefined, request: RecallRequest) {
  if (!record) return;
  const { activation, result } = record;
  if (activation.pool !== request.pool) throw new Error("双池记录与槽位不匹配");
  if (activation.batch?.id !== request.batch_id) throw new Error("本轮审查的批次绑定不能更改，请使用新小目标");
  if (activation.task === request.task && activation.scene_id === request.scene_id &&
      activation.prompt_budget_chars === request.prompt_budget_chars) return activationResponse(activation, !!result);
  if (result || activation.elements.length)
    throw new Error(`本目标的这个池已有一次激活记录（${result ? "已提交结果" : "已命中要素"}），请使用新目标开展同池另一轮`);
}

export function activateDesignPool(
  input: Omit<Activation, "registry_version" | "elements" | "prompt_chars">,
  context: string[],
  registry: PoolRegistry = poolStandards(),
  activeTells?: ReadonlySet<string>,
): Activation {
  const task = input.task.toLowerCase();
  const requested = splitIntent(task).positive;
  const frozen = context.join("\n").toLowerCase();
  const ranked = registry[input.pool].map(({ element: { signals, ...entry } }) => {
    const advisory = entry.id.startsWith("tell-");
    const query = advisory ? requested : task;
    const allowContext = !advisory || !activeTells || activeTells.has(entry.id);
    const matches = signals.filter(signal => query.includes(signal) || (allowContext && frozen.includes(signal)));
    const score = matches.reduce((sum, signal) => sum + (query.includes(signal) ? 4 : 1), 0);
    return { element: { ...entry, matches }, score };
  }).filter(entry => entry.score > 0).sort((a, b) => b.score - a.score);
  const elements: Activation["elements"] = [];
  let chars = 0;
  for (const { element } of ranked) {
    const cost = element.id.length + element.title.length + element.question.length + element.matches.join("、").length;
    if (chars + cost > input.prompt_budget_chars) continue;
    elements.push(element);
    chars += cost;
    if (elements.length === 4) break;
  }
  return poolActivationSchema.parse({ ...input, registry_version: 2, elements, prompt_chars: chars });
}
