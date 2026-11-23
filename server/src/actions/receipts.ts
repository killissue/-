// 由 server/src/actions.ts 原样迁出（拆分第 3 组，2026-11-22），逻辑未改。
import { desc, eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import * as schema from "../schema";
import { audited, truncVal } from "./lib/audit";
import { evidenceHashMatches, recipeRowHash } from "./lib/hash";
import { asRecord, okResponse } from "./lib/parse";
import { receiptOut, receiptOutSchema, recipeTitleById } from "./lib/receipt";

export const receiptActions = {
  listReceipts: defineAction({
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

  importRecipeEvidence: defineAction({
    description:
      "为一条三维配方导入一段执行证据 JSON（对象或 JSON 文本）：{ executor, toolChain, outputs: [{label, ref}], verified, note }。服务端逐项校验——executor 与 toolChain 非空、outputs 至少 1 条且每条 label 与 ref 齐全、verified 必须是布尔值——不合格逐项点名拒绝；合格则生成一条关联本配方的时刻验证收据（moment 记为 recipe3d.<配方id>，verified 布尔映射 passed/failed，产物与工具链原文存入收据）。可选 recipe_hash（执行时所依据的配方内容哈希）：传入且与配方当前 content_hash 不一致时，生成的收据带 drift 漂移标记，并在操作日志注明（导入本身仍成功）；一致或未传则无标记。",
    request: z.object({
      recipe_id: z.number().int().positive(),
      evidence: z.record(z.string(), z.unknown()).optional(),
      evidence_json: z.string().optional(),
      recipe_hash: z.string().optional(),
    }),
    response: z.object({ id: z.number(), drift: z.boolean() }),
    async handler(ctx, args) {
      let logDetail = "";
      let recipeTitle = "";
      return audited(
        ctx,
        {
          module: "receipt",
          action: "导入执行证据",
          targetType: "recipe3d",
          targetId: args.recipe_id,
        },
        async () => {
          let evidence: unknown = args.evidence;
          if (args.evidence_json !== undefined) {
            try {
              evidence = JSON.parse(args.evidence_json) as unknown;
            } catch (e) {
              throw new Error(
                `执行证据 JSON 解析失败：${e instanceof Error ? e.message : String(e)}`,
              );
            }
          }
          const ev = asRecord(evidence);
          if (!ev) {
            throw new Error(
              "执行证据必须是一个 JSON 对象 { executor, toolChain, outputs, verified, note }",
            );
          }
          const problems: string[] = [];
          const executor =
            typeof ev.executor === "string" ? ev.executor.trim() : "";
          if (!executor) problems.push("executor 不能为空");
          // toolChain：字符串或字符串数组都接受，归一化为可读文本
          let toolChain = "";
          if (typeof ev.toolChain === "string") {
            toolChain = ev.toolChain.trim();
          } else if (Array.isArray(ev.toolChain)) {
            toolChain = (ev.toolChain as unknown[])
              .filter((x): x is string => typeof x === "string")
              .map((x) => x.trim())
              .filter(Boolean)
              .join(" → ");
          }
          if (!toolChain) problems.push("toolChain 不能为空");
          const outputs: { label: string; ref: string }[] = [];
          if (!Array.isArray(ev.outputs) || ev.outputs.length === 0) {
            problems.push("outputs 至少需要 1 条产物");
          } else {
            (ev.outputs as unknown[]).forEach((o, i) => {
              const rec = asRecord(o);
              const label =
                rec && typeof rec.label === "string" ? rec.label.trim() : "";
              const ref =
                rec && typeof rec.ref === "string" ? rec.ref.trim() : "";
              if (!label) problems.push(`outputs[${i}].label 不能为空`);
              if (!ref) problems.push(`outputs[${i}].ref 不能为空`);
              if (label && ref) outputs.push({ label, ref });
            });
          }
          if (typeof ev.verified !== "boolean") {
            problems.push("verified 必须是布尔值（true / false）");
          }
          const note = typeof ev.note === "string" ? ev.note : "";
          if (problems.length > 0) {
            throw new Error(
              `执行证据校验未通过（${problems.length} 项）：${problems.join("；")}`,
            );
          }
          const db = ctx.db<typeof schema>();
          const [recipe] = await db
            .select()
            .from(schema.recipes3d)
            .where(eq(schema.recipes3d.id, args.recipe_id))
            .limit(1);
          if (!recipe) {
            throw new Error(`三维配方 #${args.recipe_id} 不存在，无法导入执行证据`);
          }
          recipeTitle = recipe.title;
          // 漂移检测：调用方回填「执行时所依据的配方哈希」时与配方当前哈希比对，
          // 不一致只标记收据并在日志注明，不拦截导入（证据本身仍是真实执行过的）。
          const currentHash = recipeRowHash(recipe);
          const drift =
            args.recipe_hash !== undefined &&
            args.recipe_hash.trim() !== "" &&
            !evidenceHashMatches(args.recipe_hash, currentHash);
          const verifiedBool = ev.verified as boolean;
          // executor 自由文本归一化到 executed_by 枚举，原文另存 executor_text 不丢
          const lower = executor.toLowerCase();
          const executedBy: "ai" | "human" | "tool" =
            lower === "ai" ||
              lower.includes("Muse") ||
              lower.includes("agent") ||
              lower.includes("智能体")
              ? "ai"
              : lower === "human" ||
                  lower.includes("人工") ||
                  lower.includes("human")
                ? "human"
                : "tool";
          const [row] = await db
            .insert(schema.executionReceipts)
            .values({
              projectId: recipe.projectId,
              moment: `recipe3d.${recipe.id}`,
              executedBy,
              note,
              verified: verifiedBool ? "passed" : "failed",
              recipeId: recipe.id,
              outputsJson: JSON.stringify(outputs),
              toolChain,
              executorText: executor,
              evidenceDrift: drift ? 1 : 0,
            })
            .returning({ id: schema.executionReceipts.id });
          if (!row) {
            throw new Error("importRecipeEvidence: insert returned no rows");
          }
          logDetail = `为配方「${recipeTitle}」生成关联收据：执行者 ${executor}；工具链 ${truncVal(toolChain)}；产物 ${outputs.length} 项；验证 ${verifiedBool ? "通过" : "未通过"}${drift ? "；证据哈希与配方当前哈希不一致（漂移）" : ""}`;
          ctx.invalidateQueries();
          return { id: row.id, drift };
        },
        (r) => ({
          targetId: r.id,
          targetLabel: recipeTitle,
          detail: logDetail,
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
