import { makeChainSummary } from "../lib/creative-chain";
import { incrementalPush, readDeliveredRefs, recommend, recordFeedback, rememberPush } from "../lib/resource-push";
import { resourcePushSchema } from "../../../../shared/execution";
import { suggestions } from "../lib/review-learning";
import { findShotJudgmentGaps, shotJudgmentReview, shotJudgmentReviewRequest } from "../../../../shared/shot-judgment";
import { frozenJudgmentInputs, parseShotJudgment, readShotJudgment, reviseShotJudgment } from "../lib/shot-judgment";
import { technicalProbeEvidence, technicalProbeInput } from "../../../../shared/shot-technical-plan";
import { bindTechnicalProbe, validateShotTechnicalPlan } from "../lib/shot-technical-plan";
import { matchCapabilityNeeds } from "../../../../shared/capability-match";
import { currentCapabilityProviders } from "../lib/capability-match";
import { boardText, parseStoryboard, syncStoryboard } from "../storyboard";
import { toolSlugs } from "../../../../shared/capability-tools.mjs";
import { registeredSkillKind } from "../../../../shared/skill-kind";
import { attemptState } from "../../../../shared/run-mode";
import { hasMasterReview } from "../../../../shared/master-review.mjs";
import { isCoreReviewSlug } from "../lib/capability";
import { loadRecord } from "../run-mode";
import { stageStyleDraftSchema } from "../../../../shared/stage-style";
import { buildStageStyleDraft } from "../lib/stage-style";
// 由 server/src/actions.ts 原样迁出（拆分第 5 组，2026-11-22），逻辑未改。
import { and, eq, inArray } from "drizzle-orm";
import { defineAction, z } from "../../../../runtime/actions";
import { stepPools } from "../../../../shared/design-pools";
import { decisionInputSchema, parseRunSteps, runStepsSchema, stepPlanSchema, stepProgressSchema, stepStatusSchema, stepUseInputSchema } from "../../../../shared/execution";
import { motionContactsInputSchema, timingKeySchema } from "../../../../shared/motion-handoff";
import { applyMotionHandoff } from "../lib/motion-handoff";
import { activateDesignPool } from "../../design-pools";
import * as schema from "../../schema";
import { audited, truncVal } from "../lib/audit";
import { stableStringify } from "../lib/hash";
import { parseInterfaces } from "../lib/capability";
import { asRecord, okResponse } from "../lib/parse";
import { getRunRow, parseRunBatches, runProgressQueries } from "../lib/run";

import { chainSummaryReceipt, promoteClaimedRun, statusTransitionSchema } from "./shared";

export const stepsRunActions = {
  planRunSteps: defineAction({
    description: "AI 开始工作前拆分小目标树。制作叶目标宜带 capability_plan：从当前意图按对象拆需求，先用 matchCapabilityNeeds 找路线，choices 写版本和原因；复杂镜头的 technical_plan 复用冻结分镜和图谱，记录唯一主路线、缺口和限时试拍。AI 判断高风险时可设 probe.review_required=true，先试演记录实测观察；完整循环试拍可选 probe.loop_check=true，自动计算接缝量尺，其他镜头不强制循环，再进入该镜正式制作；不自动执行。已交付执行单收到新批注后可用 append 追加返工目标，旧目标及结果保留。分组由子目标自动汇总。",
    request: z.object({ run_id: z.number().int().positive(), steps: z.array(stepPlanSchema).min(1).max(100), append: z.boolean().default(false) }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      return audited(ctx, { module: "run", action: "拆分执行小目标", targetType: "run", targetId: args.run_id }, async () => {
        const row = await getRunRow(ctx, args.run_id);
        if (row.status === "done" || row.status === "failed") throw new Error("终态执行单的小目标只读，请创建新执行单");
        const existing = parseRunSteps(row.stepsJson);
        if (existing.length && !args.append) throw new Error("已拆分小目标，请逐项推进，不能覆盖已有结果");
        if (args.append && (!parseRunBatches(row.batchesJson).length || existing.some(step => step.status === "running"))) throw new Error("当前交付未就绪或已有目标正在执行");
        const steps = runStepsSchema.parse([...existing, ...args.steps]);
        if (args.steps.some(step => step.technical_plan && !step.capability_plan))
          throw new Error("技术方案须附带同一目标的能力规划");
        if (args.steps.some(step => step.capability_plan)) {
          const pack = asRecord(JSON.parse(row.taskPackJson));
          const sceneIds = new Set((Array.isArray(pack?.scenes) ? pack.scenes : []).map(scene => asRecord(scene)?.id));
          const providers = await currentCapabilityProviders(ctx);
          for (const step of steps.slice(existing.length)) {
            const plan = step.capability_plan;
            if (!plan) continue;
            if (steps.some(child => child.parent_key === step.key)) throw new Error("能力需求只属于制作叶目标");
            if (plan.scene_id && !sceneIds.has(plan.scene_id)) throw new Error("能力规划的场景不在执行单冻结计划里");
            if (!plan.scene_id && sceneIds.size > 1) throw new Error("多场景执行单须指定能力规划所属场景");
            if (!plan.scene_id && sceneIds.size === 1) {
              const [sceneId] = sceneIds;
              if (typeof sceneId === "string") plan.scene_id = sceneId;
            }
            const match = matchCapabilityNeeds(plan.query, providers);
            const seen = new Set<string>();
            for (const choice of plan.choices) {
              const identity = JSON.stringify([choice.need, choice.slug, choice.route]);
              if (seen.has(identity)) throw new Error("同一能力路线不可重复选用");
              seen.add(identity);
              if (!match.results.find(item => item.need.key === choice.need)?.candidates.some(candidate =>
                candidate.slug === choice.slug && candidate.version === choice.version && candidate.contract.id === choice.route))
                throw new Error("选用路线不再匹配或版本已变化：" + choice.slug);
            }
            validateShotTechnicalPlan(step, row.taskPackJson, match);
            step.capability_match = { ...match, recorded_at: new Date().toISOString(), evidence_gate: 1 };
            if (plan.choices.length) step.capability_choices = [...new Set(plan.choices.map(choice => choice.slug))];
          }
        }
        if (args.steps.some(step=>step.capability_plan)) {
          // Keep each independently deliverable scene within the existing 32-proof batch
          // boundary; a long film can contain many such groups. Unscoped plans keep
          // the same limit. The final assembled movie resolves the selected batches.
          const proofCounts=new Map<string,number>();
          for(const step of steps){
            if (step.capability_match?.evidence_gate!==1 || !step.capability_plan) continue;
            const needed=new Set(step.capability_plan.query.needs.filter(n=>n.priority==="required").map(n=>n.key));
            for(const n of [...step.capability_plan.query.needs].reverse()) if(needed.has(n.key))
              for(const link of n.inputs_from??[])needed.add(link.need);
            const scope=step.capability_plan.scene_id??"";
            proofCounts.set(scope,(proofCounts.get(scope)??0)+needed.size);
          }
          if ([...proofCounts.values()].some(count=>count>32))
            throw new Error("同一镜头最多冻结 32 份必需能力证据（含上游）；请拆分过长镜头");
        }
        const db = ctx.db<typeof schema>();
        await db.update(schema.runs).set({ stepsJson: JSON.stringify(steps), updatedAt: new Date() }).where(eq(schema.runs.id, args.run_id));
        ctx.invalidateQueries(runProgressQueries);
        return { ok: true as const };
      }, () => ({ detail: `已拆分 ${args.steps.length} 个目标节点` }));
    },
  }),

  reviewRunShotJudgment: defineAction({
    description:"审查池的开工前查漏：先保存 AI 独立判断，再结合冻结分镜、编导关系及标准给预测风险。无批次不报实证，可保留原案，不推荐引擎。",
    request: shotJudgmentReviewRequest,
    response: shotJudgmentReview,
    async handler(ctx,args) {
      return audited(ctx,{module:"run",action:"镜头判断查漏",targetType:"run",targetId:args.run_id},async()=>{
        const row=await getRunRow(ctx,args.run_id);
        if (row.status==="done" || row.status==="failed") throw Error("终态执行单只读，请另开修订单");
        const inputs=frozenJudgmentInputs(row.taskPackJson,args.scene_id);
        const old=await readShotJudgment(ctx,args.run_id,args.scene_id);
        const table=schema.shotJudgmentReviews;
        const db=ctx.db<typeof schema>();
        const now=new Date().toISOString();
        if (args.phase==="capture") {
          if(old) {
            const saved=parseShotJudgment(old.reviewJson);
            if((saved.model??"")===(args.model??"")&&stableStringify(saved.original)===stableStringify(args.proposal)) return saved;
            throw Error("AI 原始判断已保存，不可覆盖；请用 revise 保留两版");
          }
          const advice=suggestions(ctx,[inputs.intent,inputs.motion,args.proposal.viewer_result,
            ...args.proposal.effects.map(e=>e.outcome)].join("\n"),"review",args.model);
          const checks=args.proposal.effects.every(e=>e.treatment==="stylized")
            ?advice.checks.filter(c=>c.id!=="impact"&&c.id!=="residue"):advice.checks;
          const review=shotJudgmentReview.parse({
            ...(checks.length&&{review_checks:checks}),...(args.model&&{model:args.model}),
            run_id:args.run_id,scene_id:args.scene_id,pool:"review",stage:"preflight",
            standards:activateDesignPool({pool:"review",scene_id:args.scene_id,task:args.proposal.viewer_result,at:now,prompt_budget_chars:700},
              [inputs.intent,inputs.motion,...inputs.direction]),
            snapshot:inputs.stamp,sources:inputs.sources,
            original:args.proposal,findings:findShotJudgmentGaps(args.proposal,inputs.sources),captured_at:now,
          });
          const saved=db.transaction(tx=>{
            const current=tx.select({status:schema.runs.status,pack:schema.runs.taskPackJson}).from(schema.runs)
              .where(eq(schema.runs.id,args.run_id)).get();
            if(!current||current.status==="done"||current.status==="failed"||current.pack!==row.taskPackJson) return undefined;
            return tx.insert(table).values({runId:args.run_id,sceneId:args.scene_id,reviewJson:JSON.stringify(review)})
              .onConflictDoNothing().returning({runId:table.runId}).get();
          });
          if(!saved) throw Error("执行单或原始判断已变化，请重新读取");
          return review;
        }
        if(!old) throw Error("请先保存独立的原始判断再补漏");
        const prior=parseShotJudgment(old.reviewJson);
        if(prior.snapshot!==args.snapshot||inputs.stamp!==args.snapshot) throw Error("冻结输入已变化，请重新读取原始判断");
        const review=reviseShotJudgment(prior,args.proposal,args.dispositions,now);
        if(prior.revision) {
          if(stableStringify(prior.revision.proposal)===stableStringify(args.proposal) &&
             stableStringify(prior.revision.dispositions)===stableStringify(args.dispositions)) return prior;
          throw Error("补漏后版本已保留；不要静默覆盖");
        }
        const saved=db.transaction(tx=>{
          const current=tx.select({status:schema.runs.status,pack:schema.runs.taskPackJson}).from(schema.runs)
            .where(eq(schema.runs.id,args.run_id)).get();
          if(!current||current.status==="done"||current.status==="failed"||current.pack!==row.taskPackJson) return undefined;
          return tx.update(table).set({reviewJson:JSON.stringify(review)}).where(and(eq(table.runId,args.run_id),
            eq(table.sceneId,args.scene_id),eq(table.reviewJson,old.reviewJson))).returning({runId:table.runId}).get();
        });
        if(!saved) throw Error("镜头查漏已变化，请重新读取");
        return review;
      },result=>({detail:result.scene_id+" · "+args.phase+" · "+result.findings.length+" 项提示"}));
    },
  }),

  recordRunTechnicalProbe: defineAction({
    description: "登记既有执行目标的风险试拍：按冻结范围解码并绑定本地视频原件。可记录本次试拍的 review 通过/失败与观察，高风险声明必须先通过再正式制作；声明 loop_check 的完整周期试拍会自动测接缝与运动差分并保留提示，不新增制作批次、证明审美或把候选记成调用。",
    request: technicalProbeInput.extend({run_id:z.number().int().positive()}),
    response: technicalProbeEvidence,
    async handler(ctx,args) {
      return audited(ctx,{module:"run",action:"登记镜头技术试拍",targetType:"run",targetId:args.run_id},async()=>{
        const row=await getRunRow(ctx,args.run_id);
        if (!["claimed","running"].includes(row.status)) throw Error("请先领取并开始镜头技术目标");
        const steps=parseRunSteps(row.stepsJson);
        const step=steps.find(item=>item.key===args.key);
        if (!step) throw Error("镜头技术目标不存在");
        const batches=parseRunBatches(row.batchesJson);
        const scene=step.capability_plan?.scene_id;
        if (batches.some(batch=>batch.outputs.some(out=>out.ref===args.ref) ||
            (batch.reviewed_at && (batch.full_timeline || (!!scene && batch.covers.includes(scene))))))
          throw Error("不得覆盖正式交付；已验收镜头请另开修订执行单");
        if (steps.some(item=>item.technical_probes?.some(probe=>probe.ref===args.ref)))
          throw Error("技术试拍须以新路径保留版本");
        const proof=await bindTechnicalProbe(ctx,row,step,{key:args.key,ref:args.ref,...(args.review?{review:args.review}:{}),...(args.reference_observations?{reference_observations:args.reference_observations}:{})});
        step.technical_probes=[...(step.technical_probes??[]),proof];
        const saved=ctx.db<typeof schema>().update(schema.runs)
          .set({stepsJson:JSON.stringify(runStepsSchema.parse(steps)),updatedAt:new Date()})
          .where(and(eq(schema.runs.id,row.id),eq(schema.runs.status,row.status),eq(schema.runs.stepsJson,row.stepsJson),
              eq(schema.runs.batchesJson,row.batchesJson))).returning({id:schema.runs.id}).get();
        if (!saved) throw Error("试拍核验期间执行单或批次已变化，请重新读取");
        ctx.invalidateQueries(runProgressQueries);
        return proof;
      },result=>({detail:result.scene_id+" · ["+result.start_frame+", "+result.end_frame+")"}));
    },
  }),

  updateRunStep: defineAction({
    description: "AI 实际执行时主动推进一个叶目标：开始设 running，实际完成后设 completed 并填写结果 note；每次完成立即通知总览。等待用户设 waiting，失败设 failed。note 可作为执行中的心跳与当前操作说明。实际使用 Skill 或能力后才回报 usage（登记 slug 和 kind），不要记录计划候选。开工读取 resource_push，资料用 resources --id 查阅。完成时可随请求用 resource_feedback 回报 ref 和 used、reference 或 skipped，能力和 Skill 实用仍填 usage。",
    request: z.object({ run_id: z.number().int().positive(), key: z.string(), storyboard:boardText.optional(), expected_claimed_at: z.iso.datetime().optional(), status: stepStatusSchema, note: z.string().trim().min(1).max(2000), tool: z.string().trim().min(1).max(200).optional(), evidence: z.string().max(2000).optional(), progress: stepProgressSchema.optional(), resource_feedback:z.array(z.object({ref:z.string(),state:z.enum(["used","reference","skipped"])})).max(3).optional(), usage: z.array(stepUseInputSchema).max(10).optional(), executed_tool: z.string().trim().min(1).max(120).optional(), motion_contacts: motionContactsInputSchema.optional(), contact_input_key: timingKeySchema.optional() }),
    response: okResponse.extend({ claimed_at: z.iso.datetime().nullable(), resource_push:resourcePushSchema.optional(),chain:chainSummaryReceipt, status_transition: statusTransitionSchema }),
    async handler(ctx, args) {
      return audited(ctx, { module: "run", action: "推进执行小目标", targetType: "run", targetId: args.run_id }, async () => {
        let row = await getRunRow(ctx, args.run_id);
        if (row.status !== "running" && row.status !== "claimed") throw new Error("请先领取并开始执行，终态目标只读");
        let status_transition: "claimed -> running" | undefined;
        if (row.status === "claimed" && args.status === "running") {
          const promoted = await promoteClaimedRun(ctx, row);
          row = promoted.row;
          status_transition = promoted.status_transition;
        }
        if (args.expected_claimed_at && row.claimedAt?.toISOString() !== args.expected_claimed_at) throw new Error("领取记录已变化，请重新读取交接后再回写");
        const steps = parseRunSteps(row.stepsJson);
        const target = steps.find(step => step.key === args.key);
        if (!target) throw new Error("小目标不存在，请先拆分目标");
        if (steps.some(step => step.parent_key === args.key)) throw new Error("分组进度由子目标汇总，请推进具体小目标");
        applyMotionHandoff(steps, target, args, row.taskPackJson);
        const waiting = target.status === "waiting" || args.status === "waiting";
        const beforeUses = new Set(target.usage?.map(item => item.slug));
        if (target.status === "completed" && args.status === "pending") throw new Error("已完成目标不能静默重置为待开始");
        if (args.status === "completed") {
          const missing = stepPools(target).filter(record => !record.result).map(record => record.activation.pool);
          if (missing.length) throw new Error(`请先记录本轮双池的实际结果，调用 recordRunPoolResult，key=${target.key}，待提交池为 ${missing.join("、")}`);
        }
        if (args.status === "completed" && hasMasterReview(asRecord(JSON.parse(row.taskPackJson)))) {
          const {record} = await loadRecord(ctx, row);
          if (attemptState(record.attempts, args.key, record.policy.max_auto_retries).escalate)
            throw new Error("自动重试已用完，请先复测并用 recordRunAttempt 记录成功结果");
        }
        if (args.progress && args.status !== "running") throw new Error("工具计数只在执行中回报");
        if (args.status === "running" && target.status !== "running") delete target.progress;
        if (args.progress) target.progress = args.progress;
        const now = new Date().toISOString();
        // Never infer usage from choices, a display label, or a failed operation.
        let usage = args.usage;
        if (usage === undefined && args.status === "completed" && args.executed_tool) {
          const names = toolSlugs(args.executed_tool);
          const matches = await ctx.db<typeof schema>().select().from(schema.capabilities)
            .where(inArray(schema.capabilities.slug, names));
          const cap = names.map(name => matches.find(c => c.slug === name)).find(Boolean);
          if (cap && !registeredSkillKind(cap.kind)
              && (cap.status === "wired" || names.length > 1)) {
            usage = [{ kind: "capability", slug: cap.slug }];
          }
        }
        if (usage?.length) {
          if (args.status === "pending") throw new Error("待开始状态不能记录实际使用");
          const caps = await ctx.db<typeof schema>().select().from(schema.capabilities)
            .where(inArray(schema.capabilities.slug, [...new Set(usage.map(item => item.slug))]));
          const records = [...(target.usage ?? [])];
          for (const item of usage) {
            if (isCoreReviewSlug(item.slug)) throw new Error("基础审查已并入执行单，不再单独记录能力使用");
            const cap = caps.find(row => row.slug === item.slug);
            if (!cap) throw new Error(`能力未登记：${item.slug}`);
            if (item.kind === "skill" && !["skill", "skill-pack"].includes(cap.kind.trim().toLowerCase())
              && !parseInterfaces(cap.interfacesJson).some(face => face.face === "skill")) {
              throw new Error(`未登记 Skill 类型或接口：${item.slug}`);
            }
            if (!records.some(row => row.slug === item.slug && row.kind === item.kind && row.version === cap.version)) {
              records.push({ ...item, name: cap.name, version: cap.version, at: now,
                ...(args.usage === undefined && args.evidence?.trim() ? { evidence: args.evidence.trim() } : {}) });
            }
          }
          target.usage = records.slice(-30);
        }
        const firstRunning = args.status === "running" && target.status !== "running";
        target.status = args.status;
        target.note = args.note;
        if (args.tool) target.tool = args.tool;
        if (args.evidence !== undefined) target.evidence = args.evidence;
        let freshPush: NonNullable<typeof target.resource_push> | undefined;
        if (firstRunning) {
          const delivered = readDeliveredRefs(ctx, row.id, row.stepsJson);
          freshPush = incrementalPush(recommend(ctx, row.projectId, row.taskPackJson, target), delivered);
          if (freshPush.length) target.resource_push = [...(target.resource_push ?? []), ...freshPush].slice(0, 3);
          rememberPush(ctx, row.id, delivered, freshPush);
        }
        recordFeedback(target,args.resource_feedback);
        const previous = target.updates.at(-1);
        if (!previous || previous.status !== args.status || previous.note !== args.note || previous.tool !== target.tool || previous.evidence !== target.evidence || previous.contact_input_key !== args.contact_input_key || (args.progress && JSON.stringify(previous.progress) !== JSON.stringify(args.progress))) {
          target.updates.push({ at: now, status: args.status, tool: target.tool, note: args.note, evidence: target.evidence, ...(args.contact_input_key ? { contact_input_key: args.contact_input_key } : {}), ...(args.progress ? { progress: args.progress } : {}) });
          const excess = Math.max(0, target.updates.length - 500);
          if (excess) {
            target.updates.splice(0, excess);
            target.omitted_updates += excess;
          }
        }
        if (args.status === "running" && !target.started_at) target.started_at = now;
        target.completed_at = args.status === "completed" ? now : null;
        target.updated_at = now;
        runStepsSchema.parse(steps);
        const db = ctx.db<typeof schema>();
        const persist={stepsJson:JSON.stringify(steps),updatedAt:new Date()};
        if(args.storyboard!==undefined) {
          const pack=JSON.parse(row.taskPackJson);
          if(args.status!=="completed" || pack.purpose==="sketch" || pack.voice_version_id || !Array.isArray(pack.scenes) || pack.scenes.length)
            throw Error("仅无冻结场景的画面单可在完成小目标时同步分镜");
          const board=parseStoryboard(args.storyboard,pack.fps);
          db.transaction(tx=>{
            syncStoryboard(tx,row.projectId,pack.project.version,board);
            tx.update(schema.runs).set(persist).where(eq(schema.runs.id,args.run_id)).run();
          });
          ctx.invalidateQueries(["scenes","projects"]);
        } else await db.update(schema.runs).set(persist).where(eq(schema.runs.id,args.run_id));
        const nextUses = new Set(target.usage?.map(item => item.slug));
        const usageChanged = beforeUses.size !== nextUses.size || [...nextUses].some(slug => !beforeUses.has(slug));
        ctx.invalidateQueries([...runProgressQueries, ...(waiting ? ["human-tasks"] : []), ...(usageChanged ? ["capability-usage"] : [])]);
        return { ok: true as const, ...(firstRunning ? { resource_push: freshPush ?? [] } : {}), claimed_at: row.claimedAt?.toISOString() ?? null,
          chain:makeChainSummary({...row,stepsJson:persist.stepsJson}), ...(status_transition && { status_transition }) };
      }, () => ({ detail: `${args.key} → ${args.status}；${args.note.slice(0, 120)}` }));
    },
  }),

  recordRunDecision: defineAction({
    description: "在具体小目标的操作明细记录已确认的用户决定或 AI 选型、理由、采用的经验编号及接手动作。此操作不推进小目标状态。调试单可附分阶段风格迁移，已有双镜验收才返回候选经验草稿；不自动入库。",
    request: z.object({ run_id: z.number().int().positive(), key: z.string(), decision: decisionInputSchema }),
    response: okResponse.extend({ style_draft:stageStyleDraftSchema.optional() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "run", action: "记录创作决定", targetType: "run", targetId: args.run_id }, async () => {
        const row = await getRunRow(ctx, args.run_id);
        if (row.status === "done" || row.status === "failed") throw new Error("终态执行单的决定只读");
        const steps = parseRunSteps(row.stepsJson);
        const target = steps.find(step => step.key === args.key);
        if (!target || steps.some(step => step.parent_key === args.key)) throw new Error("请选择一个具体小目标");
        let draft;
        const trial = args.decision.style_trial;
        if (trial) {
          if (row.status !== "running" || (await loadRecord(ctx,row)).record.mode !== "debug")
            throw new Error("只在执行中的调试单提炼风格候选");
          const pack = JSON.parse(row.taskPackJson);
          const scenes = new Set<string>((Array.isArray(pack.scenes) ? pack.scenes : []).flatMap((scene: unknown) => {
            const item = asRecord(scene);
            return typeof item?.id === "string" ? [item.id] : [];
          }));
          const built=buildStageStyleDraft(trial,parseRunBatches(row.batchesJson),scenes,row.id,row.projectId,args.decision.reason);
          const [project]=await ctx.db<typeof schema>().select({mode:schema.projects.projectMode}).from(schema.projects).where(eq(schema.projects.id,row.projectId)).limit(1);
          // Reverse drafts are only issued by the evidence case, with provenance attached.
          if (project?.mode!=="reverse") draft=built;
        }
        const db = ctx.db<typeof schema>();
        const lessonIds = [...new Set(args.decision.lesson_ids)];
        if (lessonIds.length) {
          const found = await db.select({ id: schema.lessons.id }).from(schema.lessons).where(inArray(schema.lessons.id, lessonIds));
          if (found.length !== lessonIds.length) throw new Error("决定引用了不存在的经验编号");
        }
        const now = new Date();
        target.decisions = [...(target.decisions ?? []), { ...args.decision, lesson_ids: lessonIds, at: now.toISOString() }];
        runStepsSchema.parse(steps);
        await db.update(schema.runs).set({ stepsJson: JSON.stringify(steps), updatedAt: now }).where(eq(schema.runs.id, args.run_id));
        ctx.invalidateQueries(runProgressQueries);
        return { ok: true as const, ...(draft && {style_draft:draft}) };
      }, () => ({ detail: `${args.key} · ${args.decision.source} · ${truncVal(args.decision.choice)}` }));
    },
  }),
};
