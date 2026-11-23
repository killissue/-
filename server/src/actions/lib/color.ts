// 由 server/src/actions.ts 原样迁出（拆分第 2 组，2026-11-22），逻辑未改。
import { eq } from "drizzle-orm";
import { type Ctx, z } from "../../../../runtime/actions";
import * as schema from "../../schema";
import { asRecord } from "./parse";

// ---------- 配色方案（Material Color Utilities 导入） ----------
// 导入形态 {seed, variant?, light, dark}：seed 须为 #RRGGBB；light 与 dark 必须各含
// 8 个核心角色且均为合法 hex（#RRGGBB），额外角色保留；缺失 / 非法逐项点名。
export const COLOR_CORE_ROLES = [
  "primary",
  "onPrimary",
  "primaryContainer",
  "secondary",
  "tertiary",
  "error",
  "surface",
  "outline",
] as const;

export const HEX_RRGGBB_RE = /^#[0-9A-Fa-f]{6}$/;

export function parseRoleMap(raw: string): Record<string, string> {
  try {
    const v: unknown = JSON.parse(raw);
    const o = asRecord(v);
    if (!o) return {};
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(o)) {
      if (typeof val === "string") out[k] = val;
    }
    return out;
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
      errors: ["配色方案必须是 JSON 对象（形如 {seed, variant?, light, dark}）"],
      seed: "",
      variant: "",
      light: {},
      dark: {},
    };
  }
  const seed = typeof root.seed === "string" ? root.seed.trim() : "";
  if (!seed) {
    errors.push("seed 缺失：种子色必须为 #RRGGBB 格式");
  } else if (!HEX_RRGGBB_RE.test(seed)) {
    errors.push(`seed 必须为 #RRGGBB 格式（当前为 ${JSON.stringify(root.seed)}）`);
  }
  const variant = typeof root.variant === "string" ? root.variant.trim() : "";
  const validateSide = (
    side: "light" | "dark",
  ): Record<string, string> => {
    const raw = root[side];
    const obj = asRecord(raw);
    if (!obj) {
      errors.push(
        `${side} 缺失或不是对象：必须为 {角色: hex} 的角色色值表，且含 8 个核心角色（${COLOR_CORE_ROLES.join("、")}）`,
      );
      return {};
    }
    const out: Record<string, string> = {};
    for (const role of COLOR_CORE_ROLES) {
      if (!(role in obj)) {
        errors.push(`${side} 缺少核心角色 ${role}`);
      }
    }
    for (const [role, val] of Object.entries(obj)) {
      if (typeof val !== "string" || !HEX_RRGGBB_RE.test(val.trim())) {
        errors.push(
          `${side}.${role} 不是合法 hex（须为 #RRGGBB，当前为 ${JSON.stringify(val)}）`,
        );
      } else {
        out[role] = val.trim();
      }
    }
    return out;
  };
  const light = validateSide("light");
  const dark = validateSide("dark");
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
});

// 导入一份配色方案（校验 + 落库）：input 为已解析的对象（{seed, variant?, light, dark}）。
// 校验不过抛中文错误并逐项点名（经各动作的 audited 入操作日志）；项目不存在同样拒绝。
export async function insertColorScheme(
  ctx: Ctx,
  projectId: number,
  input: unknown,
): Promise<{ id: number; seed: string; variant: string }> {
  const v = validateColorScheme(input);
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
      seed: args.seed ?? "",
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
  return {
    id: row.id,
    project_id: row.projectId,
    seed: row.seed,
    variant: row.variant,
    light: parseRoleMap(row.lightJson),
    dark: parseRoleMap(row.darkJson),
    created_at: row.createdAt.toISOString(),
  };
}
