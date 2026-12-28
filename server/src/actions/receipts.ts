// 由 server/src/actions.ts 原样迁出（拆分第 3 组，2026-11-22），逻辑未改。
import { desc, eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import * as schema from "../schema";
import { audited, truncVal } from "./lib/audit";
import { okResponse } from "./lib/parse";
import { receiptOut, receiptOutSchema, recipeTitleById } from "./lib/receipt";

export const receiptActions = {
  listReceipts: defineAction({
    readOnly: true,
    description:
      "列出时刻验证收据（可按项目筛选），按时间倒序；关联了三维配方的收据带 recipe_id 与配方标题，导入过执行证据的带 outputs / tool_chain / executor_text；drift 为漂移标记（导入证据时传入的配方哈希与配方当时哈希不一致时为 true）。",
    request: z.object({
      project_id: z.number().int().positive().optional(),
    }),
    response: z.object({ receipts: z.array(receiptOutSchema) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const projectRows = await db.select().from(schema.projects);
      const nameById = new Map(projectRows.map((p) => [p.id, p.name]));
      const titleByRecipeId = await recipeTitleById(ctx);
      const rows = args.project_id
        ? await db
            .select()
            .from(schema.executionReceipts)
            .where(eq(schema.executionReceipts.projectId, args.project_id))
            .orderBy(desc(schema.executionReceipts.id))
        : await db
            .select()
            .from(schema.executionReceipts)
            .orderBy(desc(schema.executionReceipts.id));
      return {
        receipts: rows.map((r) =>
          receiptOut(
            r,
            nameById.get(r.projectId) ?? "(已删除项目)",
            r.recipeId != null
              ? (titleByRecipeId.get(r.recipeId) ?? null)
              : null,
          ),
        ),
      };
    },
  }),

  addReceipt: defineAction({
    description:
      "登记一条时刻验证收据：某项目的某场景时刻地址被执行过（执行方 ai/human/tool），带说明与验证状态（passed/failed/unverified）；时刻地址非空。可选 recipe_id 关联同项目的一条三维配方（必须真实存在且属于该项目，否则拒绝）。",
    request: z.object({
      project_id: z.number().int().positive(),
      moment: z.string(),
      executed_by: z.enum(["ai", "human", "tool"]),
      note: z.string(),
      verified: z.enum(["passed", "failed", "unverified"]),
      recipe_id: z.number().int().positive().nullable().optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      let recipeTitle = "";
      return audited(
        ctx,
        {
          module: "receipt",
          action: "登记时刻验证收据",
          targetType: "receipt",
          targetLabel: args.moment.trim(),
        },
        async () => {
          if (!args.moment.trim()) {
            throw new Error("时刻地址不能为空");
          }
          const db = ctx.db<typeof schema>();
          const recipeId = args.recipe_id ?? null;
          if (recipeId !== null) {
            const [rec] = await db
              .select()
              .from(schema.recipes3d)
              .where(eq(schema.recipes3d.id, recipeId))
              .limit(1);
            if (!rec) {
              throw new Error(`关联的三维配方 #${recipeId} 不存在`);
            }
            if (rec.projectId !== args.project_id) {
              throw new Error(
                `关联的三维配方「${rec.title}」不属于这个项目，不能关联`,
              );
            }
            recipeTitle = rec.title;
          }
          const [row] = await db
            .insert(schema.executionReceipts)
            .values({
              projectId: args.project_id,
              moment: args.moment.trim(),
              executedBy: args.executed_by,
              note: args.note,
              verified: args.verified,
              recipeId,
            })
            .returning({ id: schema.executionReceipts.id });
          if (!row) throw new Error("addReceipt: insert returned no rows");
          ctx.invalidateQueries();
          return { id: row.id };
        },
        (r) => ({
          targetId: r.id,
          detail: `项目 #${args.project_id}；执行方 ${args.executed_by}；验证状态 ${args.verified}${recipeTitle ? `；关联三维配方「${recipeTitle}」` : ""}${args.note ? `；说明：${truncVal(args.note)}` : ""}`,
        }),
      );
    },
  }),

  deleteReceipt: defineAction({
    description: "删除一条时刻验证收据。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      return audited(
        ctx,
        {
          module: "receipt",
          action: "删除时刻验证收据",
          targetType: "receipt",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.executionReceipts)
            .where(eq(schema.executionReceipts.id, args.id))
            .limit(1);
          label = old?.moment ?? "";
          await db
            .delete(schema.executionReceipts)
            .where(eq(schema.executionReceipts.id, args.id));
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label }),
      );
    },
  }),
} satisfies ActionsModule;
