// 设计双池召回。要素来自 core 设计系统的判断标准单元（library/design-systems/core/units/standards/），
// 不再写死在代码里；内容与顺序迁自原 registry_version 2，故召回记录仍标 registry_version 2。
import { z } from "zod";
import { poolActivationSchema } from "../../shared/design-pools";
import { type PoolRegistry, poolStandards } from "./design-standards";

type Activation = z.infer<typeof poolActivationSchema>;
export function activateDesignPool(
  input: Omit<Activation, "registry_version" | "elements" | "prompt_chars">,
  context: string[],
  registry: PoolRegistry = poolStandards(),
): Activation {
  const task = input.task.toLowerCase();
  const frozen = context.join("\n").toLowerCase();
  const ranked = registry[input.pool].map(({ element: { signals, ...entry } }) => {
    const matches = signals.filter(signal => task.includes(signal) || frozen.includes(signal));
    const score = matches.reduce((sum, signal) => sum + (task.includes(signal) ? 4 : 1), 0);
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
