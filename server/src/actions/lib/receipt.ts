// 由 server/src/actions.ts 原样迁出（拆分第 3 组，2026-11-22），逻辑未改。
import { type Ctx, z } from "../../../../runtime/actions";
import * as schema from "../../schema";
import { parseRunOutputs, runOutputSchema } from "./run";

export const receiptOutSchema = z.object({
  id: z.number(),
  project_id: z.number(),
  project_name: z.string(),
  moment: z.string(),
  executed_by: z.enum(["ai", "human", "tool"]),
  note: z.string(),
  verified: z.enum(["passed", "failed", "unverified"]),
  // 可选关联的三维配方（同项目 recipes3d）：id 可空，title 为当时的配方标题（悬空时为 null）
  recipe_id: z.number().nullable(),
  recipe_title: z.string().nullable(),
  // 执行证据字段（导入执行证据时写入；手工收据为空）：产物引用、工具链原文、执行者原文
  outputs: z.array(runOutputSchema),
  tool_chain: z.string(),
  executor_text: z.string(),
  // 漂移标记：导入证据时传入的 recipe_hash 与配方当时哈希不一致则为 true（手工收据恒 false）
  drift: z.boolean(),
  created_at: z.string(),
});

export function receiptOut(
  row: typeof schema.executionReceipts.$inferSelect,
  projectName: string,
  recipeTitle: string | null = null,
) {
  return {
    id: row.id,
    project_id: row.projectId,
    project_name: projectName,
    moment: row.moment,
    executed_by: row.executedBy,
    note: row.note,
    verified: row.verified,
    recipe_id: row.recipeId ?? null,
    recipe_title: row.recipeId != null ? recipeTitle : null,
    outputs: parseRunOutputs(row.outputsJson),
    tool_chain: row.toolChain,
    executor_text: row.executorText,
    drift: row.evidenceDrift === 1,
    created_at: row.createdAt.toISOString(),
  };
}

/** 配方 id → 标题映射（收据展示关联配方标题用；查不到的 id 不入表，展示为 null） */
export async function recipeTitleById(
  ctx: Ctx,
): Promise<Map<number, string>> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.recipes3d);
  return new Map(rows.map((r) => [r.id, r.title]));
}
