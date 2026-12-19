import { directionText } from "../../../../shared/project-imagination";
// 设计系统栈解析器（综合体第 4 期）：展开继承链、按栈顺序合并单元与 Token、处理钉选和互斥冲突、算指纹。
// 只读：不写文件、不改数据库。任务包冻结、预览、执行单复核都调用它。
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { eq } from "drizzle-orm";
import { type Ctx } from "../../../../runtime/actions";
import {
  designStackRecordSchema, EMPTY_STACK, type DesignStackInput, type DesignStackRecord, type StackResolution,
} from "../../../../shared/design-stack";
import { systemManifestSchema } from "../../../../shared/design-unit";
import { extendsChain, loadArchivedUnits, type RegistryUnit } from "../../design-registry";
import { isRetiredDesignSystem, liveDesignSystemId } from "../../retired-design-systems";
import * as schema from "../../schema";
import { BusinessError } from "./audit";
import { designSystemsDir, fromRegistry, loadDesignUnits, type UnitDetail } from "./design-unit-lookup";
import { stableStringify } from "./hash";

type Layer = { system_id: string; role: DesignStackInput["entries"][number]["role"]; via: string };
type Slot = { unit: UnitDetail; position: number; pinned: boolean };
type Conflict = StackResolution["conflicts"][number];

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const unitRef = (unit: UnitDetail) => ({
  id: unit.id, system_id: unit.system_id, version: unit.version, content_hash: unit.content_hash, status: unit.status,
  production_ready: Boolean(unit.body["production_ready"]),
});

export async function readProjectStack(ctx: Ctx, projectId: number): Promise<DesignStackRecord | null> {
  const [row] = await ctx.db<typeof schema>().select().from(schema.projectDesignStacks).where(eq(schema.projectDesignStacks.projectId, projectId)).limit(1);
  if (!row) return null;
  const record = designStackRecordSchema.parse(JSON.parse(row.recordJson));
  const { stack } = record;
  const keepPins = (pins: Record<string, string>) => Object.fromEntries(Object.entries(pins).filter(([, id]) => !isRetiredDesignSystem(id)));
  return { ...record, stack: { ...stack, entries: stack.entries.filter(entry => !isRetiredDesignSystem(entry.system_id)),
    pins: { ...stack.pins, units: keepPins(stack.pins.units), tokens: keepPins(stack.pins.tokens) } } };
}

// 没有保存过栈的项目：按旧的单选设计系统推出等价的栈（core + 该系统）。
export function legacyStack(designSystemId: string): DesignStackInput {
  designSystemId = liveDesignSystemId(designSystemId);
  return { ...EMPTY_STACK, entries: designSystemId ? [{ system_id: designSystemId, role: "full" }] : [] };
}

export interface ResolvedStack {
  resolution: StackResolution;
  active_units: UnitDetail[];
  selected_units: (ReturnType<typeof unitRef> & { kind: UnitDetail["kind"]; matched_by: string[] })[];
  review_pending: { unit_id: string; system_id: string; case_ids: number[] }[];
}

// corpus：项目目标、剧本与场景文本（小写）；普通单元可按触发词召回；Skill 只收明确钉选项（共最多 60 个）。
export async function resolveDesignStack(ctx: Ctx, input: DesignStackInput, corpus = ""): Promise<ResolvedStack> {
  const { registry, units } = await loadDesignUnits(ctx);
  const byId = new Map(registry.systems.map(system => [system.id, system]));
  const warnings: string[] = [];
  for (const entry of input.entries) if (!byId.has(entry.system_id)) throw new BusinessError(`设计系统「${entry.system_id}」不存在`);

  const layers: Layer[] = [];
  const push = (id: string, role: Layer["role"], via: string) => {
    if (id === "core" && !input.include_core) return;
    const existing = layers.find(layer => layer.system_id === id);
    if (existing) {
      if (id !== "core" && existing.via !== via) warnings.push(`「${id}」已经通过 ${existing.via} 引入，位置和用法按首次出现（${existing.role}）`);
      return;
    }
    layers.push({ system_id: id, role, via });
  };
  if (input.include_core && byId.has("core")) push("core", "full", "core");
  for (const entry of input.entries) {
    let chain: string[];
    try { chain = extendsChain(registry, entry.system_id); }
    catch (error) { throw new BusinessError(error instanceof Error ? error.message : String(error)); }
    for (const id of chain) push(id, entry.role, entry.system_id);
  }
  if (!input.include_core) warnings.push("已关闭 core：公共的工具、指南、模板和判断标准不会进入任务包");

  // 单元：按层从低到高合并，同 id 栈顶胜出；exclude 去掉下层带来的单元；已废弃的不生效。
  const bySystem = new Map<string, UnitDetail[]>();
  for (const unit of units) {
    const list = bySystem.get(unit.system_id) ?? [];
    list.push(unit);
    bySystem.set(unit.system_id, list);
  }
  const table = new Map<string, Slot>();
  const conflicts: Conflict[] = [];
  const counts = { overridden: 0, excluded: 0, disabled: 0, deprecated: 0 };
  layers.forEach((layer, position) => {
    const system = byId.get(layer.system_id)!;
    for (const id of system.exclude) {
      const previous = table.get(id);
      if (!previous) continue;
      table.delete(id);
      counts.excluded++;
      conflicts.push({ kind: "excluded", unit_id: id, winner: null, loser: previous.unit.system_id, reason: `「${layer.system_id}」排除了这个单元` });
    }
    if (layer.role === "foundation-only") return;
    for (const unit of bySystem.get(layer.system_id) ?? []) {
      if (unit.status === "deprecated") { counts.deprecated++; continue; }
      const previous = table.get(unit.id);
      if (previous) {
        counts.overridden++;
        conflicts.push({ kind: "override", unit_id: unit.id, winner: layer.system_id, loser: previous.unit.system_id, reason: "同 id 单元，栈中靠上的一方胜出" });
      }
      table.set(unit.id, { unit, position, pinned: false });
    }
  });
  for (const [unitId, systemId] of Object.entries(input.pins.units)) {
    const position = layers.findIndex(layer => layer.system_id === systemId);
    const unit = (bySystem.get(systemId) ?? []).find(item => item.id === unitId);
    if (position < 0 || layers[position]!.role === "foundation-only" || !unit) {
      warnings.push(`钉选无效：栈中的「${systemId}」没有可用的单元 ${unitId}`);
      continue;
    }
    if (unit.status === "deprecated") warnings.push(`钉选的单元 ${unitId}（${systemId}）已废弃`);
    const previous = table.get(unitId);
    if (previous?.unit.system_id !== systemId) conflicts.push({ kind: "pin", unit_id: unitId, winner: systemId, loser: previous?.unit.system_id ?? null, reason: "钉选指定来源" });
    table.set(unitId, { unit, position, pinned: true });
  }

  // 版本钉选：用该单元的历史版本（修改或回退时存下的旧版本）替换当前版本。
  for (const [unitId, version] of Object.entries(input.pins.versions)) {
    const slot = table.get(unitId);
    if (!slot) { warnings.push(`版本钉选无效：栈中没有生效的单元 ${unitId}`); continue; }
    if (slot.unit.version === version) continue;
    const owner = registry.units.find(item => item.origin === "manifest" && item.system_id === slot.unit.system_id && item.manifest.id === unitId);
    const archived = owner ? loadArchivedUnits(owner as RegistryUnit, designSystemsDir(ctx)).find(item => item.manifest.version === version) : undefined;
    if (!archived) { warnings.push(`版本钉选无效：${unitId}（${slot.unit.system_id}）没有历史版本 ${version}`); continue; }
    if (archived.manifest.status === "deprecated") warnings.push(`版本钉选的 ${unitId}@${version} 已废弃`);
    conflicts.push({ kind: "pin", unit_id: unitId, winner: `${slot.unit.system_id}@${version}`, loser: `${slot.unit.system_id}@${slot.unit.version}`, reason: `钉选历史版本 ${version}（当前为 ${slot.unit.version}）` });
    const base = fromRegistry(archived);
    table.set(unitId, { ...slot, unit: { ...base, open_case_ids: slot.unit.open_case_ids, review_warnings: slot.unit.review_warnings } });
  }

  // 互斥冲突：从栈顶往下看，保留靠上（或钉选）的一方，停用另一方；只警告，不阻止建执行单。
  const ordered = [...table.values()].sort((a, b) => b.position - a.position || a.unit.id.localeCompare(b.unit.id));
  for (const item of ordered) {
    if (table.get(item.unit.id) !== item) continue;
    for (const otherId of item.unit.relations.conflicts) {
      const rival = table.get(otherId);
      if (!rival || rival === item) continue;
      const keepRival = rival.pinned && !item.pinned;
      const [winner, loser] = keepRival ? [rival, item] : [item, rival];
      table.delete(loser.unit.id);
      counts.disabled++;
      conflicts.push({
        kind: "exclusive", unit_id: loser.unit.id, winner: `${winner.unit.system_id}/${winner.unit.id}`, loser: `${loser.unit.system_id}/${loser.unit.id}`,
        reason: `与 ${winner.unit.id} 互斥，保留${keepRival ? "钉选的一方" : "栈中靠上的一方"}`,
      });
      warnings.push(`互斥冲突：停用 ${loser.unit.id}（${loser.unit.system_id}），保留 ${winner.unit.id}（${winner.unit.system_id}）；可用钉选或调整栈顺序改用另一方`);
      if (loser === item) break;
    }
  }

  // 视觉基础：上游系统取 DESIGN.md 与 Token 文件；自建、派生系统取 system.json 的 foundation。
  const libraryRoot = resolve(designSystemsDir(ctx), "..");
  const foundations: StackResolution["foundations"] = [];
  for (const layer of layers) {
    if (layer.role === "units-only") continue;
    const system = byId.get(layer.system_id)!;
    let design: string | null = null;
    let tokens: string | null = null;
    if (system.vendored) {
      design = `design-systems/${system.dir}/DESIGN.md`;
      tokens = system.vendored.tokensFile ? `design-systems/${system.dir}/${system.vendored.tokensFile}` : null;
    } else {
      try {
        const manifest = systemManifestSchema.parse(JSON.parse(readFileSync(resolve(designSystemsDir(ctx), system.dir, "system.json"), "utf8")));
        if (manifest.foundation.design) design = `design-systems/${system.dir}/${manifest.foundation.design}`;
        if (manifest.foundation.tokens) tokens = `design-systems/${system.dir}/${manifest.foundation.tokens}`;
      } catch { /* 清单问题由注册表扫描报告 */ }
    }
    if (design || tokens) foundations.push({ system_id: system.id, design, tokens });
  }

  // Token：按 token 名合并，栈顶覆盖；只合并 JSON 格式的 Token 文件（tokens: [{name, value}]）。
  const merged = new Map<string, { value: string; system: string; losers: string[] }>();
  const sources = new Map<string, Map<string, string>>();
  const unreadable: string[] = [];
  for (const foundation of foundations) {
    if (!foundation.tokens) continue;
    if (!foundation.tokens.endsWith(".json")) { unreadable.push(foundation.tokens); continue; }
    let list: Map<string, string>;
    try {
      const raw = JSON.parse(readFileSync(resolve(libraryRoot, foundation.tokens), "utf8")) as { tokens?: unknown };
      const items = Array.isArray(raw.tokens) ? raw.tokens as { name?: unknown; value?: unknown }[] : [];
      list = new Map(items.flatMap(item => typeof item?.name === "string" && item.value !== undefined && item.value !== null ? [[item.name, String(item.value)] as [string, string]] : []));
    } catch { unreadable.push(foundation.tokens); continue; }
    sources.set(foundation.system_id, list);
    for (const [name, value] of list) {
      const previous = merged.get(name);
      merged.set(name, { value, system: foundation.system_id, losers: previous ? [...previous.losers, previous.system] : [] });
    }
  }
  if (unreadable.length) warnings.push(`有 ${unreadable.length} 个 Token 文件不是可合并的 JSON，只按路径引用：${unreadable.join("、")}`);
  const pinned: StackResolution["tokens"]["pinned"] = [];
  for (const [name, systemId] of Object.entries(input.pins.tokens)) {
    const value = sources.get(systemId)?.get(name);
    if (value === undefined) { warnings.push(`钉选无效：栈中「${systemId}」的 Token 文件里没有 ${name}`); continue; }
    const previous = merged.get(name);
    merged.set(name, { value, system: systemId, losers: previous ? [...previous.losers, previous.system].filter(item => item !== systemId) : [] });
    pinned.push({ name, system_id: systemId, value });
  }
  const overridden = [...merged.entries()].filter(([, token]) => token.losers.length)
    .map(([name, token]) => ({ name, winner: token.system, losers: token.losers, value: token.value }));
  if (overridden.length > 200) warnings.push(`被覆盖的 Token 共 ${overridden.length} 个，报告只列前 200 个`);

  const layerOut = layers.map(layer => {
    const system = byId.get(layer.system_id)!;
    return { system_id: system.id, name: system.name, origin: system.origin, version: system.version, manifest_hash: system.manifest_hash, role: layer.role, via: layer.via };
  });
  const primary = [...foundations].reverse()[0]?.system_id ?? "";
  const legacy = [...foundations].reverse().find(item => byId.get(item.system_id)?.origin === "vendored")?.system_id ?? "";
  const active = [...table.values()].map(slot => slot.unit).sort((a, b) => a.id.localeCompare(b.id));
  const fingerprint = sha256(stableStringify({
    // 没有版本钉选时不带 versions 键，与加入版本钉选之前冻结的指纹一致
    stack: Object.keys(input.pins.versions).length ? input : { ...input, pins: { units: input.pins.units, tokens: input.pins.tokens } },
    layers: layerOut.map(layer => [layer.system_id, layer.version, layer.manifest_hash, layer.role]),
    units: active.map(unit => [unit.system_id, unit.id, unit.content_hash]), conflicts, tokens: overridden, pinned,
  }));
  const resolution: StackResolution = {
    stack: input, layers: layerOut, primary_system_id: primary, legacy_design_system_id: legacy, foundations,
    unit_counts: { active: active.length, ...counts }, conflicts,
    tokens: { merged: merged.size, overridden: overridden.slice(0, 200), pinned, unreadable }, warnings, fingerprint,
  };

  const text = corpus.toLowerCase();
  const explicitSkills = active.filter(unit => unit.kind === "skill" && unit.status !== "deprecated" &&
    (table.get(unit.id)?.pinned || input.pins.versions[unit.id] === unit.version))
    .map(unit => ({ ...unitRef(unit), kind: unit.kind, matched_by: ["手动钉选"] }));
  const matchedUnits = text ? active.filter(unit => unit.kind !== "skill").flatMap(unit => {
    const matched = [...new Set(unit.triggers.filter(trigger => trigger && text.includes(trigger.toLowerCase())))];
    return matched.length ? [{ ...unitRef(unit), kind: unit.kind, matched_by: matched }] : [];
  }).sort((a, b) => b.matched_by.length - a.matched_by.length || a.id.localeCompare(b.id)) : [];
  const selected = [...explicitSkills, ...matchedUnits].slice(0, 60);
  const review_pending = selected.flatMap(item => {
    const unit = table.get(item.id)!.unit;
    return unit.open_case_ids.length ? [{ unit_id: unit.id, system_id: unit.system_id, case_ids: unit.open_case_ids }] : [];
  });
  return { resolution, active_units: active, selected_units: selected, review_pending };
}

// 任务包里的匹配语料：项目目标、剧本和场景文本。
export function stackCorpus(project: { goal: string; imaginationJson?:string }, script: string, scenes: { intent: string; style: string; camera: string; motion: string; material: string; sound: string; keep: string; avoid: string }[]): string {
  return [directionText(project), script, ...scenes.flatMap(scene => [scene.intent, scene.style, scene.camera, scene.motion, scene.material, scene.sound, scene.keep])].join("\n").toLowerCase();
}
