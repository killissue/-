// 由 server/src/actions.ts 原样迁出（拆分第 2 组，2026-11-22），逻辑未改。
import { and, eq } from "drizzle-orm";
import { type Ctx, type LocalDatabase, z } from "../../../../runtime/actions";
import { normalizeProjectPalette, projectPaletteSchema } from "../../../../shared/project-palette";
import * as schema from "../../schema";
import { asRecord } from "./parse";
import { recordPickerUse } from "./picker-stats";

// 项目色板由命名角色和 #RRGGBB 色值组成，不依赖任何外部生成器。
export const HEX_RRGGBB_RE = /^#[0-9A-Fa-f]{6}$/;

export function parseRoleMap(raw: string): Record<string, string> {
  try {
    const v: unknown = JSON.parse(raw);
    const o = asRecord(v);
    if (!o) return {};
    return Object.fromEntries(Object.entries(o).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch {
    return {};
  }
}

export type ColorSchemeValidation = {
  errors: string[];
  seed: string;
  variant: string;
  light: Record<string, string>;
  dark: Record<string, string>;
};

export function validateColorScheme(input: unknown): ColorSchemeValidation {
  const errors: string[] = [];
  const root = asRecord(input);
  if (!root) {
    return {
      errors: ["配色方案必须是 JSON 对象（形如 {seed?, variant?, light?, dark?}）"],
      seed: "",
      variant: "",
      light: {},
      dark: {},
    };
  }
  let seed = typeof root.seed === "string" ? root.seed.trim() : "";
  if (root.seed !== undefined && (typeof root.seed !== "string" || !HEX_RRGGBB_RE.test(seed))) {
    errors.push("seed 必须为 #RRGGBB 格式（也可以省略）");
  }
  const variant = typeof root.variant === "string" ? root.variant.trim() : "";
  const validateSide = (side: "light" | "dark"): Record<string, string> => {
    if (root[side] === undefined) return {};
    const obj = asRecord(root[side]);
    if (!obj) {
      errors.push(`${side} 必须为 {角色: 色值} 的对象`);
      return {};
    }
    const roles: [string, string][] = [];
    for (const [role, value] of Object.entries(obj)) {
      if (!role.trim()) {
        errors.push(`${side} 的颜色角色名不能为空`);
      } else if (typeof value !== "string" || !HEX_RRGGBB_RE.test(value.trim())) {
        errors.push(`${side}.${role} 不是合法色值（须为 #RRGGBB）`);
      } else {
        roles.push([role, value.trim()]);
      }
    }
    return Object.fromEntries(roles);
  };
  const light = validateSide("light");
  const dark = validateSide("dark");
  const first = Object.values(light)[0] ?? Object.values(dark)[0];
  if (!first && !errors.length) errors.push("light 或 dark 至少需要一个颜色角色");
  // Derive the card swatch when omitted, preserving the stored/frozen pack schema.
  if (!seed && first) seed = light.primary ?? dark.primary ?? first;
  return { errors, seed, variant, light, dark };
}

export const colorSchemeOutSchema = z.object({
  id: z.number(),
  project_id: z.number(),
  seed: z.string(),
  variant: z.string(),
  light: z.record(z.string(), z.string()),
  dark: z.record(z.string(), z.string()),
  created_at: z.string(),
  palette: projectPaletteSchema.optional(),
  selected: z.boolean(),
});

export function selectPaletteRow(db: Pick<LocalDatabase<typeof schema>, "select" | "update" | "insert">, projectId: number, id: number | null) {
  const table = schema.colorSchemes;
  const inProject = eq(table.projectId, projectId);
  const target = id === null ? undefined : and(inProject, eq(table.id, id));
  if (target) {
    const row = db.select({ selected: table.isSelected }).from(table).where(target).get();
    if (!row) throw new Error("色板不存在或不属于该项目");
    if (row.selected) return;
  }
  db.update(table).set({ isSelected: false }).where(and(inProject, eq(table.isSelected, true))).run();
  if (target && id !== null) {
    db.update(table).set({ isSelected: true }).where(target).run();
    recordPickerUse(db, "palette", [id]);
  }
}

// 导入一份配色方案（校验 + 落库）：input 为已解析的对象（{seed?, variant?, light?, dark?}）。
// 校验不过抛中文错误并逐项点名（经各动作的 audited 入操作日志）；项目不存在同样拒绝。
export async function insertColorScheme(
  ctx: Ctx,
  projectId: number,
  input: unknown,
): Promise<{ id: number; seed: string; variant: string }> {
  const object = asRecord(input);
  const native = object && ("version" in object || "colors" in object)
    ? normalizeProjectPalette(object)
    : undefined;
  const first = native?.order?.[0];
  const v = native && first !== undefined
    ? { errors: [], seed: native.colors[first]!, variant: "", light: {}, dark: {} }
    : validateColorScheme(input);
  if (v.errors.length > 0) {
    throw new Error(
      `配色方案校验未通过（${v.errors.length} 项）：${v.errors.join("；")}`,
    );
  }
  const db = ctx.db<typeof schema>();
  const [proj] = await db
    .select()
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId))
    .limit(1);
  if (!proj) throw new Error("项目不存在，无法导入配色方案");
  const [row] = await db
    .insert(schema.colorSchemes)
    .values({
      projectId,
      seed: v.seed,
      variant: v.variant,
      lightJson: JSON.stringify(v.light),
      darkJson: JSON.stringify(v.dark),
      paletteJson: native ? JSON.stringify(native) : "",
    })
    .returning({ id: schema.colorSchemes.id });
  if (!row) throw new Error("importColorScheme: insert returned no rows");
  ctx.invalidateQueries();
  return { id: row.id, seed: v.seed, variant: v.variant };
}

// 从动作参数解析配色方案输入：优先 scheme_json（JSON 文本）→ scheme（对象）→ 顶层 seed/variant/light/dark 字段拼装
export function resolveColorSchemeInput(args: {
  scheme?: Record<string, unknown>;
  scheme_json?: string;
  seed?: string;
  variant?: string;
  light?: Record<string, unknown>;
  dark?: Record<string, unknown>;
}): unknown {
  if (args.scheme_json !== undefined && args.scheme_json.trim() !== "") {
    try {
      return JSON.parse(args.scheme_json) as unknown;
    } catch (e) {
      throw new Error(
        `配色方案 JSON 解析失败：${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
  if (args.scheme !== undefined) return args.scheme;
  if (
    args.seed !== undefined ||
    args.light !== undefined ||
    args.dark !== undefined
  ) {
    return {
      seed: args.seed,
      variant: args.variant ?? "",
      light: args.light ?? {},
      dark: args.dark ?? {},
    };
  }
  throw new Error(
    "缺少配色方案内容：请传入 scheme（JSON 对象）、scheme_json（JSON 文本），或 seed / light / dark 字段",
  );
}

export const colorSchemeImportRequest = z.object({
  project_id: z.number().int().positive(),
  scheme: z.record(z.string(), z.unknown()).optional(),
  scheme_json: z.string().optional(),
  seed: z.string().optional(),
  variant: z.string().optional(),
  light: z.record(z.string(), z.unknown()).optional(),
  dark: z.record(z.string(), z.unknown()).optional(),
});

export function colorSchemeOut(row: typeof schema.colorSchemes.$inferSelect) {
  const palette = row.paletteJson ? normalizeProjectPalette(JSON.parse(row.paletteJson)) : undefined;
  return {
    id: row.id,
    project_id: row.projectId,
    seed: row.seed,
    variant: row.variant,
    light: palette?.colors ?? parseRoleMap(row.lightJson),
    dark: parseRoleMap(row.darkJson),
    created_at: row.createdAt.toISOString(),
    selected: row.isSelected,
    ...(palette ? { palette } : {}),
  };
}
