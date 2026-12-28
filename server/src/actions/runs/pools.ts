import { recommend } from "../lib/resource-push";
import { recallLessons } from "../lib/lesson-recall";
import { creativeRequirements, creativeIntent } from "../../../../shared/project-imagination";
import { frozenTells } from "../lib/continuity";
import { splitIntent } from "../lib/visual-intent";
// 由 server/src/actions.ts 原样迁出（拆分第 5 组，2026-11-22），逻辑未改。
import { eq } from "drizzle-orm";
import { defineAction, z } from "../../../../runtime/actions";
import { poolActivationSchema, poolLabels, poolResultSchema, runPoolSchema, stepPools, putStepPool } from "../../../../shared/design-pools";
import { stepPlanSchema } from "../../../../shared/execution";
import { activateDesignPool, activationResponse, existingActivation } from "../../design-pools";
import * as schema from "../../schema";
import { audited } from "../lib/audit";
import { stableStringify } from "../lib/hash";
import { asRecord, okResponse } from "../lib/parse";
import { activePoolGoal, parseRunBatches } from "../lib/run";

import { savePoolSteps } from "./shared";

export const poolsRunActions = {
  activateRunPool: defineAction({
    description: "先用 planRunSteps 拆目标、claimRun 领取（先后均可），再用 updateRunStep 将叶目标设为 running。传同一 key，执行单可为 claimed 或 running。按任务和冻结场景召回想象池或审查池，并以与 resource_push 相同的经验召回附 lesson_reference（also_pushed 表示推送也推了同一条）。仅无命中且未交结果时可按 hint 调整后重试。审查无批次只能报预测风险。",
    request: z.object({
      run_id: z.number().int().positive(), key: stepPlanSchema.shape.key,
      ...poolActivationSchema.pick({ pool: true, task: true, scene_id: true }).shape,
      batch_id: z.string().trim().min(1).max(160).optional(),
      prompt_budget_chars: poolActivationSchema.shape.prompt_budget_chars.default(700),
    }),
    response: z.object({ activation: poolActivationSchema, hint: z.string().optional() }),
    async handler(ctx, args) {
      const { run_id, key, pool, task, scene_id, batch_id, prompt_budget_chars } = args;
      return audited(ctx, { module: "run", action: "激活设计双池", targetType: "run", targetId: run_id }, async () => {
        const { run, steps, step } = await activePoolGoal(ctx, run_id, key);
        if (pool === "imagination" && batch_id) throw new Error("想象池不能绑定审查批次");
        const prior = stepPools(step).find(record => record.activation.pool === pool);
        const replay = existingActivation(prior, args);
        if (replay) return replay;
        const pack = asRecord(JSON.parse(run.taskPackJson));
        const scenes = (Array.isArray(pack?.scenes) ? pack.scenes : []).flatMap(scene => {
          const item = asRecord(scene);
          return item && (!scene_id || item.id === scene_id) ? [item] : [];
        });
        if (scene_id && !scenes.length) throw new Error("冻结计划中没有该场景");
        const direction = creativeIntent.safeParse(pack?.creative_intent).data;
        const constraints=direction?.constraints ?? creativeRequirements.safeParse(pack?.creative_requirements).data?.constraints;
        const context = [step.title, ...(pool==="review" ? [direction?.intent ?? "",constraints ?? ""] : []), ...scenes.flatMap(scene =>
          [scene.title, scene.why, scene.style, scene.camera, scene.motion, scene.sound].filter((value): value is string => typeof value === "string"))].map(text => splitIntent(text).positive);
        const batch = prior?.activation.batch ?? (batch_id ? parseRunBatches(run.batchesJson).find(item => item.id === batch_id) : undefined);
        if (batch_id && !batch?.outputs.length) throw new Error("审查批次不存在或没有已登记的产物");
        const now = new Date();
        const activation = activateDesignPool({ pool, task, ...(scene_id ? { scene_id } : {}), at: now.toISOString(), prompt_budget_chars,
          ...(batch ? { batch: { id: batch.id, outputs: batch.outputs } } : {}) }, context, undefined,
            pack?.visual_direction ? new Set(frozenTells(pack, scene_id).map(t => t.unit_id.replace("standards/review.", ""))) : undefined);
        // 双池与 resource_push 共用同一套经验召回（DU-003）：推送推过的经验
        // 在这里以 also_pushed 标注，双池问到的经验推送侧同样可见。
        const project = ctx.db<typeof schema>().select().from(schema.projects).where(eq(schema.projects.id, run.projectId)).get();
        if (project) {
          const pushed = new Set([...(step.resource_push ?? []), ...recommend(ctx, run.projectId, run.taskPackJson, step)]
            .flatMap(item => item.ref.startsWith("lesson:") ? [Number(item.ref.slice(7))] : []));
          const recall = recallLessons(ctx, project, [task, step.title, project.goal, ...context].join("\n"), pushed);
          const items = [];
          let chars = activation.prompt_chars;
          for (const item of recall.items) {
            const cost = item.rule.length + item.matchedBy.join("、").length + 12;
            if (chars + cost > prompt_budget_chars) continue;
            items.push(item); chars += cost;
          }
          if (items.length) { activation.lesson_reference = { ...recall, items }; activation.prompt_chars = chars; }
        }
        putStepPool(step, { activation });
        savePoolSteps(ctx, run, steps, now);
        return activationResponse(activation);
      }, ({ activation }) => ({ detail: `${key} · ${poolLabels[pool]} · ${activation.elements.map(item => item.id).join("、") || "无匹配要素"}` }));
    },
  }),

  recordRunPoolResult: defineAction({
    description: "用激活时的 running 叶目标 key 保存可检验假设或审查发现。想象池无论是否命中均可用 element_id=「@free」 提交自由假设。无结果可交空数组和 conclusion。实证发现必须定位到绑定批次产物。",
    request: z.object({ run_id: z.number().int().positive(), key: stepPlanSchema.shape.key, result: poolResultSchema }),
    response: okResponse,
    async handler(ctx, args) {
      return audited(ctx, { module: "run", action: "记录设计双池结果", targetType: "run", targetId: args.run_id }, async () => {
        const { run, steps, step } = await activePoolGoal(ctx, args.run_id, args.key);
        const record = stepPools(step).find(item => item.activation.pool === args.result.pool);
        const activation = record?.activation;
        if (!activation) throw new Error(`请先为叶目标 ${args.key} 调用 activateRunPool，pool=${args.result.pool}`);
        const prior = record?.result;
        if (prior) {
          if (stableStringify(prior) === stableStringify(args.result)) return { ok: true as const };
          throw new Error("本轮双池结果已保存，请在新小目标继续审查或探索");
        }
        const now = new Date();
        putStepPool(step, runPoolSchema.parse({ activation, result: args.result, reported_at: now.toISOString() }));
        savePoolSteps(ctx, run, steps, now);
        return { ok: true as const };
      }, () => ({ detail: `${args.key} · ${poolLabels[args.result.pool]} · ${args.result.conclusion.slice(0, 120)}` }));
    },
  }),
};
