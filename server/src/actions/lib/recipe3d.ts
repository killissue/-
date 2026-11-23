// 由 server/src/actions.ts 原样迁出（拆分第 2 组，2026-11-22），逻辑未改。
import { z } from "../../../../runtime/actions";
import * as schema from "../../schema";
import { recipeRowHash } from "./hash";
import { asRecord } from "./parse";

export const RECIPE3D_KNOWN_TOP_KEYS = new Set([
  "format",
  "schemaVersion",
  "geometries",
  "materials",
  "nodes",
  "camera",
  "environment",
  "effects",
  "shadow",
  "lights",
  "fog",
  "motion",
  "timeline",
]);

export type Recipe3dValidation = {
  errors: string[];
  warnings: string[];
  counts: { geometries: number; materials: number; nodes: number };
  format: string;
};

export function validateRecipe3d(recipe: unknown): Recipe3dValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const counts = { geometries: 0, materials: 0, nodes: 0 };
  const root = asRecord(recipe);
  if (!root) {
    return {
      errors: ["配方必须是 JSON 对象（顶层不能是数组或标量）"],
      warnings,
      counts,
      format: "",
    };
  }
  for (const key of Object.keys(root)) {
    if (!RECIPE3D_KNOWN_TOP_KEYS.has(key)) {
      warnings.push(`顶层字段「${key}」不在已知契约字段内（只警告，不拦截保存）`);
    }
  }
  const format = typeof root.format === "string" ? root.format : "";
  if (root.format !== "67js.scene") {
    errors.push(
      `format 必须等于 "67js.scene"（当前为 ${root.format === undefined ? "缺失" : JSON.stringify(root.format)}）`,
    );
  }
  if (root.schemaVersion !== 1) {
    errors.push(
      `schemaVersion 必须等于 1（当前为 ${root.schemaVersion === undefined ? "缺失" : JSON.stringify(root.schemaVersion)}）`,
    );
  }
  const tables = ["geometries", "materials", "nodes"] as const;
  const idSets: Record<(typeof tables)[number], Set<string>> = {
    geometries: new Set(),
    materials: new Set(),
    nodes: new Set(),
  };
  for (const table of tables) {
    const arr = root[table];
    if (!Array.isArray(arr)) {
      errors.push(`${table} 必须是数组（当前为 ${arr === undefined ? "缺失" : typeof arr}）`);
      continue;
    }
    counts[table] = arr.length;
    arr.forEach((item, i) => {
      const o = asRecord(item);
      if (!o) {
        errors.push(`${table}[${i}] 必须是对象`);
        return;
      }
      const id = o.id;
      if (typeof id !== "string" || id.trim() === "") {
        errors.push(`${table}[${i}].id 必须是非空字符串`);
        return;
      }
      if (idSets[table].has(id)) {
        errors.push(`${table}[${i}].id「${id}」在 ${table} 表内重复（id 必须唯一）`);
        return;
      }
      idSets[table].add(id);
    });
  }
  // nodes 引用完整性：parent → nodes、geometry → geometries、material → materials
  if (Array.isArray(root.nodes)) {
    root.nodes.forEach((item, i) => {
      const o = asRecord(item);
      if (!o) return;
      const refs: [string, (typeof tables)[number], string][] = [
        ["parent", "nodes", "节点"],
        ["geometry", "geometries", "几何"],
        ["material", "materials", "材质"],
      ];
      for (const [field, table, label] of refs) {
        const v = o[field];
        if (v === undefined || v === null) continue;
        if (typeof v !== "string" || !idSets[table].has(v)) {
          errors.push(
            `nodes[${i}].${field} 引用了不存在的${label} id「${typeof v === "string" ? v : JSON.stringify(v)}」（${table} 表中无此 id）`,
          );
        }
      }
    });
  }
  return { errors, warnings, counts, format };
}

export function parseRecipeJson(raw: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(raw);
    const o = asRecord(v);
    return o ?? {};
  } catch {
    return {};
  }
}

export const recipe3dCountsSchema = z.object({
  geometries: z.number(),
  materials: z.number(),
  nodes: z.number(),
});

export const recipe3dOutSchema = z.object({
  id: z.number(),
  project_id: z.number(),
  title: z.string(),
  recipe: z.record(z.string(), z.unknown()),
  // 内容哈希（SHA-256，配方规范化 JSON）：漂移检测用，界面短显前 8 位
  content_hash: z.string(),
  counts: recipe3dCountsSchema,
  warnings: z.array(z.string()),
  valid: z.boolean(),
  errors: z.array(z.string()),
  created_at: z.string(),
  updated_at: z.string(),
});

export function recipe3dOut(row: typeof schema.recipes3d.$inferSelect) {
  const recipe = parseRecipeJson(row.recipeJson);
  const v = validateRecipe3d(recipe);
  return {
    id: row.id,
    project_id: row.projectId,
    title: row.title,
    recipe,
    content_hash: recipeRowHash(row),
    counts: v.counts,
    warnings: v.warnings,
    valid: v.errors.length === 0,
    errors: v.errors,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}
