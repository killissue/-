// 由 server/src/actions.ts 原样迁出（拆分第 2 组，2026-11-22），逻辑未改。
import { createHash } from "node:crypto";
import * as schema from "../../schema";
import { asRecord } from "./parse";

// ---------- 哈希与漂移检测（三条原则之三：双向同步 + 漂移检测 + 最小变更） ----------
// 规范化序列化：对象键递归排序后 JSON 化——同一份内容不论键序如何写，
// 得到的字符串恒等，哈希才可比。这是历史配方 content_hash 与执行单规划指纹的共同口径。
export function stableStringify(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) {
    return `[${v.map((x) => stableStringify(x)).join(",")}]`;
  }
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).sort();
    return `{${keys
      .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

// SHA-256（FIPS 180-4），输入按 UTF-8 编码。仅用于内容哈希/指纹比对。
// 原先是手写实现（原平台的动作层不能引入宿主模块）；本地版改用 node:crypto，
// tests/hash-vectors.test.ts 用 FIPS 标准向量锁定输出。
export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/** 配方内容哈希：对配方规范化 JSON 算 SHA-256（服务端生成，用于备份兼容）。
 * 规范化口径：键递归排序之外，三表（geometries/materials/nodes）按 id 排序后再序列化——
 * 三表是 id 键的集合，行序不承载语义，同一配方换行序重存哈希不变；
 * 其余数组（如 position 坐标）保持原序。 */
export function recipeContentHash(recipe: unknown): string {
  const root = asRecord(recipe);
  if (!root) return sha256Hex(stableStringify(recipe));
  const canon: Record<string, unknown> = { ...root };
  for (const table of ["geometries", "materials", "nodes"] as const) {
    const arr = root[table];
    if (Array.isArray(arr)) {
      canon[table] = [...arr].sort((a, b) => {
        const ia = asRecord(a);
        const ib = asRecord(b);
        const ka = ia && typeof ia.id === "string" ? ia.id : "";
        const kb = ib && typeof ib.id === "string" ? ib.id : "";
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
    }
  }
  return sha256Hex(stableStringify(canon));
}

/** 由配方全文字段（recipe_json 字符串）算内容哈希；解析失败按空对象计 */
export function hashRecipeJsonString(recipeJson: string): string {
  try {
    return recipeContentHash(JSON.parse(recipeJson) as unknown);
  } catch {
    return recipeContentHash({});
  }
}

/** 配方记录的当前哈希：已存值优先，旧行（空串）按全文即时补算，不回写 */
export function recipeRowHash(row: typeof schema.recipes3d.$inferSelect): string {
  return row.contentHash
    ? row.contentHash
    : hashRecipeJsonString(row.recipeJson);
}

// 比较实际执行计划，排除生成时间、执行收据等运行结果；避免脚本/帧率/画面变更仍显示一致。
// Registry revision is a concurrency token; unrelated category edits do not change this project's semantic content.
export function semanticFingerprint(value:unknown){
 const record=asRecord(value);
 if(!record)return undefined;
 const {revision,...content}=record;
 return stableStringify(content);
}
export function packFingerprint(pack: unknown, scopedChecks?: string[]): string | null {
  const o = asRecord(pack);
  if (!o || !asRecord(o.project) || !Array.isArray(o.scenes) || typeof o.fps !== "number") return null;
  const index = asRecord(o.index);
  const recipeRefs = Array.isArray(index?.recipes3d) ? index.recipes3d : [];
  const recipes = Array.isArray(o.recipes3d) ? o.recipes3d : [];
  // 老快照没有配方哈希时无法证明配方内容相同，明确未知，不能只比较三表数量。
  if (recipes.length && recipeRefs.length !== recipes.length) return null;
  if (recipeRefs.some(ref => typeof asRecord(ref)?.content_hash !== "string")) return null;
  return sha256Hex(stableStringify({
    ...(asRecord(o.production_handoff)?.version ? {delivery:asRecord(o.production_handoff)?.version}:{}),
    format: o.format, title: o.title, project: o.project, fps: o.fps, formats: o.formats,
    design: o.design, designSystem: o.designSystem, scenes: o.scenes,
    recipes: recipeRefs, capabilities: o.capabilities, checks: scopedChecks ?? o.checks,
    // Feedback is a consumable queue. createRun moves it to annotations.
    ...(o.creative_intent ? { creative_intent:o.creative_intent } : {}),
    ...(o.creative_requirements ? { creative_requirements:o.creative_requirements } : {}),
    ...(o.render_relations ? { render_relations:o.render_relations } : {}),
    ...(o.semantic ? { semantic:semanticFingerprint(o.semantic) } : {}),
    ...(o.stage_style ? { stage_style:o.stage_style, stage_style_unavailable:o.stage_style_unavailable } : {}),
    ...(o.script_layout ? { script_layout: o.script_layout } : {}),
    ...(o.story_event_track ? { story_event_track: o.story_event_track } : {}),
    ...(o.story_event_track_warning ? { story_event_track_warning: o.story_event_track_warning } : {}),
    ...(asRecord(o.diffusion) ? {diffusion:{revision:asRecord(o.diffusion)!.revision,goal:asRecord(o.diffusion)!.goal}} : {}),
    lessons: o.lessons, knownFailures: o.knownFailures, designContracts: o.designContracts,
    // 设计系统栈只取解析指纹；没有栈的旧快照不带这个键，指纹与以前一致
    ...(asRecord(o.designStack) ? { designStack: asRecord(o.designStack)!.fingerprint } : {}),
  }));
}
