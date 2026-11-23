// 判断标准（standard 单元）的读取：想象池、审查池按 body.pool 从这里取要素（路线图阶段 E）。
// 目前只读 core 设计系统的标准；项目设计系统栈叠加在综合体第 4 期（路线图 G）接入。
import { standardBodySchema, type StandardBody } from "../../shared/design-unit";
import { getDesignRegistry, type DesignRegistry } from "./design-registry";

export interface PoolStandard {
  unit_id: string;
  version: string;
  content_hash: string;
  element: { id: string; title: string; question: string; signals: string[] };
  body: StandardBody;
}
export type PoolKind = "imagination" | "review";
export type PoolRegistry = Record<PoolKind, PoolStandard[]>;

// 已废弃（deprecated）的标准不参加召回；同一池里要素 id 重复时保留顺序在前的一条并报告。
export function poolStandards(registry: DesignRegistry = getDesignRegistry(), systemId = "core"): PoolRegistry & { issues: string[] } {
  const result: PoolRegistry & { issues: string[] } = { imagination: [], review: [], issues: [] };
  const ranked: (PoolStandard & { order: number })[] = [];
  for (const unit of registry.units) {
    const m = unit.manifest;
    if (unit.system_id !== systemId || m.kind !== "standard" || m.status === "deprecated") continue;
    const body = standardBodySchema.parse(m.body ?? {});
    if (!body.pool) continue;
    ranked.push({ unit_id: m.id, version: m.version, content_hash: unit.content_hash, order: body.pool.order, body,
      element: { id: body.pool.element_id, title: m.name, question: body.question, signals: m.triggers } });
  }
  ranked.sort((a, b) => a.order - b.order || a.unit_id.localeCompare(b.unit_id));
  for (const item of ranked) {
    const standard: PoolStandard = { unit_id: item.unit_id, version: item.version, content_hash: item.content_hash, element: item.element, body: item.body };
    const pool = result[standard.body.pool!.kind];
    const twin = pool.find(item => item.element.id === standard.element.id);
    if (twin) { result.issues.push(`${standard.unit_id}：要素 id「${standard.element.id}」与 ${twin.unit_id} 重复，已忽略`); continue; }
    pool.push(standard);
  }
  return result;
}
