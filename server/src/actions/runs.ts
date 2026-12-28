import { freezeStoryEventTrack, summarizeStoryEventTrack, storyEventSummarySchema } from "../../../shared/story-event-track";
import { requiredHandoff } from "../../../shared/creative-guidance.mjs";
import { bindings, freezeShots } from "./lib/shot-controls";
import {makeChainSummary} from "./lib/creative-chain";
import {resolveSelectedStyle,selectedStyleSchema} from "./lib/style-tree";
import { keywordHints, keywordHintReceipt, keywordHintRequest } from "./lib/keyword-bridge";
import {compactCreativeReference} from "../../../shared/creative-reference-brief.mjs";
import {freezePerformancePlan} from "../../../shared/performance-assets";
import {verifyPerformanceAssets} from "./lib/performance-assets";
import {deliverySelection,deliverySummary,frozenDelivery} from "../../../shared/production-handoff";
import {selectDelivery} from "./lib/delivery";
import { recommend, recordFeedback } from "./lib/resource-push";
import { recallLessons } from "./lib/lesson-recall";
import { resourcePushSchema } from "../../../shared/execution";
import { frozenPath, pathSummarySchema } from "../../../shared/creative-path-work-order";
import { suggestions } from "./lib/review-learning";
import { creativeRequirements, creativeIntent, adoptedIntent, explicitRequirements } from "../../../shared/project-imagination";
import { findShotJudgmentGaps, shotJudgmentReview, shotJudgmentReviewRequest } from "../../../shared/shot-judgment";
import { frozenJudgmentInputs, parseShotJudgment, readShotJudgment, reviseShotJudgment } from "./lib/shot-judgment";
import { technicalProbeEvidence, technicalProbeInput } from "../../../shared/shot-technical-plan";
import { bindTechnicalProbe, validateShotTechnicalPlan } from "./lib/shot-technical-plan";
import { capabilityAcceptanceProgress } from "./lib/capability-evidence";
import { capabilityStepViewSchema, matchCapabilityNeeds } from "../../../shared/capability-match";
import { currentCapabilityProviders, stepCapabilityContext } from "./lib/capability-match";
import { directorReferenceSchema, parsedDirectorReference } from "../../../shared/director-reference";
import { annotationPaperSchema, parsedAnnotationPaper } from "../../../shared/annotation-paper";
import { boardText, parseStoryboard, syncStoryboard, prepareStoryboard, insertStoryboard } from "./storyboard";
import { toolSlugs } from "../../../shared/capability-tools.mjs";
import { registeredSkillKind } from "../../../shared/skill-kind";
import { frozenTells } from "./lib/continuity";
import { compareDirections, directionSchema, splitIntent } from "./lib/visual-intent";
import { fixedRegionSchema } from "../../../shared/style-observation";
import { regionCheck } from "./lib/fixed-region";
import { attemptState } from "../../../shared/run-mode";
import { masterReview, masterPolicy, hasMasterReview } from "../../../shared/master-review.mjs";
import { isCoreReviewSlug } from "./lib/capability";
import { masterReviewSchema } from "../../../shared/master-review-schema";
import { loadRecord } from "./run-mode";
import { runStage } from "../../../runtime/local-assist.mjs";
import { stageSummary } from "../../../shared/stage-summary.mjs";
import { styleSummarySchema, stageStyleDraftSchema, stageStyleSnapshotSchema, styleStageSchema, stageStyleRuleSchema } from "../../../shared/stage-style";
import { buildStageStyleDraft } from "./lib/stage-style";
import { batchCloseout, requireReviewedBatch, isLateReview } from "../../../shared/run-closeout";
import { requireRunAcceptance } from "./lib/run-acceptance";
import { performanceBoundaries } from "./lib/performance-review";
import { sketchRenderFrames } from "../../../shared/sketch-playback";
import basicElementMotion from "../../../shared/basic-element-motion-default.json";
import { frozenResourceWorkflowSummary } from "../../../shared/scene-resources";
// 由 server/src/actions.ts 原样迁出（拆分第 5 组，2026-11-22），逻辑未改。
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import { annotationDesignResourcesSchema } from "../../../shared/annotation-resources";
import { poolActivationSchema, poolKindSchema, poolLabels, poolResultSchema, runPoolSchema, stepPools, putStepPool } from "../../../shared/design-pools";
import { sketchDocumentSchema, sketchSubmissionSchema } from "../../../shared/design-sketch";
import { designId } from "../../../shared/design-space";
import { RECENT_RUN_PICKER_LIMIT, decisionInputSchema, decisionSchema, effectiveStepStatus, goalSummary, parseRunSteps, runStepsSchema, runWorkflow, stepPlanSchema, stepProgressSchema, stepStatusSchema, stepUseInputSchema, workflowSchema } from "../../../shared/execution";
import { motionContactsInputSchema, motionHandoff, motionHandoffSchema, motionStepKeySchema, timingKeySchema } from "../../../shared/motion-handoff";
import { applyMotionHandoff } from "./lib/motion-handoff";
import { parsePreferences } from "../../../shared/preferences";
import { activateDesignPool, activationResponse, existingActivation } from "../design-pools";
import { freezeRenderRelations, requireRenderReceipt } from "./lib/render-relations";
import { readDesignLatest, readDesignSketch } from "../design-space";
import * as schema from "../schema";
import { audited, truncVal } from "./lib/audit";
import { packFingerprint, stableStringify } from "./lib/hash";
import { parseInterfaces } from "./lib/capability";
import { asRecord, okResponse } from "./lib/parse";
import { parseFormats } from "./lib/scene";
import { workflowDelivery, activePoolGoal, annotationBlocking, annotationStaleHandled, getRunRow, parsedAnchor, parsedAudioAnchor, parsedAnnotationResources, parseRunBatches, runOut, runOutputSchema, runOutSchema, runProgressQueries, runPurpose, type RunRow, snapshotInfo } from "./lib/run";
import { buildPackObject, sceneWithFeedback, type TaskPackObject } from "./lib/task-pack";

import { frozenChecks, newSelfChecks, requireSelfCheck, selfCheckProfile } from "./lib/self-check";

// Match runPurpose(): only the literal "sketch" in a valid snapshot is a sketch.
const runIdFields={id:z.number({error:"id 须为正整数"}).int().positive().optional(),run_id:z.number({error:"run_id 须为正整数"}).int().positive().optional()};
function validRunId(x:{id?:number;run_id?:number},ctx:z.RefinementCtx){
  if(x.id===undefined&&x.run_id===undefined)ctx.addIssue({code:"custom",path:["run_id"],message:"请填写执行单编号 run_id（旧字段 id 也可）"});
  if(x.id!==undefined&&x.run_id!==undefined&&x.id!==x.run_id)ctx.addIssue({code:"custom",path:["run_id"],message:"run_id 与 id 不一致，请只指定同一执行单"});
}
const chainSummaryReceipt=z.object({summary:z.string(),read_more:z.object({action:z.literal("getChainReport"),args:z.object({run_id:z.number().int()})})}).optional();
const isSketchRun = sql`(case when json_valid(${schema.runs.taskPackJson}) then json_extract(${schema.runs.taskPackJson}, '$.purpose') else null end) is 'sketch'`;

// A delayed empty recall must not replace a concurrent hit or submitted result.
function keywordGoal(pack: unknown,title:string) {
  const record=asRecord(pack), project=asRecord(record?.project), index=asRecord(record?.index);
  return (typeof project?.goal==="string"&&project.goal)||(typeof index?.project==="string"&&index.project)||title;
}
function savePoolSteps(ctx: Ctx, run: RunRow, steps: z.infer<typeof runStepsSchema>, now: Date) {
  const saved = ctx.db<typeof schema>().update(schema.runs).set({
    stepsJson: JSON.stringify(runStepsSchema.parse(steps)), updatedAt: now,
  }).where(and(eq(schema.runs.id, run.id), eq(schema.runs.status, run.status),
    eq(schema.runs.stepsJson, run.stepsJson))).returning({ id: schema.runs.id }).get();
  if (!saved) throw new Error("执行进度已变化，请重新读取小目标及双池记录后再试");
  ctx.invalidateQueries(runProgressQueries);
}

export const runActions = {
  buildTaskPack: defineAction({
    description:
      "把项目生成制作任务快照 JSON（结构：title / fps / formats / design / scenes[{id, dur, why, layers, cues, guides, constraints, eventsByFormat, moments}]，guides 为该场挂载的参考指南 [{id, title, path: guides/<id>.md}]、未挂为空数组；事件按格式计算再保守合并；项目有配色方案时 design 段带 colorSchemes [{id, seed, variant, light, dark}]（指定后仅带选中项，未指定则按旧规则全部带入；新版另带 palette）、无则不出现该段；项目选了设计系统时顶层带 designSystem 契约引用；另带 receipts 段汇总本项目已登记的时刻验证收据；经验自动带入：以项目全部场景文本（why/constraints/图层内容/cue 标识）匹配经验 triggers，命中的已验证经验进 lessons 段 [{id, rule, why, check, matchedBy}]、命中的失败经验进 knownFailures 段 [{id, rule, failureReason, matchedBy}] 作反模式警告，候选经验不带入），返回 JSON 字符串供预览/复制/下载。scenes 全文之前另有 index 索引段（渐进式披露）：项目名/fps/格式/场景清单（id+标题+时长+时刻名）/checks 总数与所属能力/能力 id 清单/配色种子清单，与全文同源生成、计数一致，执行者先读 index 再决定是否展开全文。",
    request: z.object({ project_id: z.number().int().positive() }),
    response: z.object({ json: z.string() }),
    async handler(ctx, args) {
      return audited(
        ctx,
        {
          module: "taskpack",
          action: "生成任务包",
          targetType: "project",
          targetId: args.project_id,
        },
        async () => {
          const pack = await buildPackObject(ctx, args.project_id);
          return { json: JSON.stringify(pack, null, 2), pack };
        },
        (r) => ({
          targetLabel: r.pack.title,
          // 只记摘要与计数，任务包全文不入日志
          detail: `任务包：${r.pack.scenes.length} 场景、${r.pack.checks.length} 条 checks${r.pack.designSystem ? `、设计系统 ${r.pack.designSystem.name}` : ""}、经验带入 ${Array.isArray(r.pack.lessons) ? r.pack.lessons.length : 0} 条、失败警告 ${Array.isArray(r.pack.knownFailures) ? r.pack.knownFailures.length : 0} 条`,
        }),
      ).then(({ json }) => ({ json }));
    },
  }),

  // ----- 执行单（任务包领取执行 + 回写收据） -----

  createRun: defineAction({
    description:
      "已确认的协作成果随制作单冻结，明确要求自动加入验收。可用 getDeliveryBoard 预览，delivery 传版本与分类覆盖。以项目当前任务包的完整快照生成一张执行单（状态待领取）。需要先验收再结单时传 require_batch_review=true。标题可自定义，缺省为「项目名 · 执行单 #序号」。快照创建后冻结，之后再改规划不影响它。生成时遍历快照全部场景的 marks：带 prompt 或 skillId 的标记各转成一条预置批注挂到新执行单（origin=preset、address=场景.标记名、text=标记备注、kind=change、status=open），普通标记不生成。",
    request: z.object({
      project_id: z.number().int().positive(),
      title: z.string().default(""),
      scene_skip_reason: z.string().trim().max(500).optional()
        .describe("仅限确实无需分镜的制作。说明本次具体用途以及为什么不需要场景规划。已有分镜须先录入。"),
      require_batch_review: z.boolean().optional().describe("为 true 时，须由用户先验收最新交付批次才能结单。"),
      shot_bindings: bindings.optional().describe("将可信 Canvas 镜头与当前参数冻结到制作单，仅支持原速等长镜头"),
      delivery: deliverySelection.optional(),
      acceptance_checks: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
      voice_version_id: z.number().int().positive().optional(),
      self_check_profile: selfCheckProfile.optional(),
      fixed_region: fixedRegionSchema.optional(),
      keyword_hints:keywordHintRequest,
    }),
    response: z.object({ id: z.number(), title: z.string(), resource_push:resourcePushSchema, ...keywordHintReceipt,chain:chainSummaryReceipt }),
    async handler(ctx, args) {
      return audited(
        ctx,
        {
          module: "run",
          action: "生成执行单",
          targetType: "run",
          targetLabel: args.title.trim(),
        },
        async () => {
          const db = ctx.db<typeof schema>();
          const shell=db.select({brief:schema.projects.creativePathJson,started:schema.projects.creativePathStarted})
            .from(schema.projects).where(eq(schema.projects.id,args.project_id)).get();
          if(shell?.brief&&!shell.started)throw Error("请先按用户指引启动项目，再创建执行单");
          const basePack = await buildPackObject(ctx, args.project_id);
          const voice=args.voice_version_id!==undefined;
          if(voice&&args.delivery)throw Error("配音单不接收制作交接");
          const plan=voice?undefined:selectDelivery(basePack.production_handoff,args.delivery);
          const required=requiredHandoff(plan);
          const checks = [...new Set([...args.acceptance_checks,...required])];
          if(checks.length>50)throw Error("合并后的验收项超过 50 条，请核对分类并拆分执行单");
          if (args.fixed_region) {
            if (!basePack.scenes.length || args.voice_version_id !== undefined)
              throw Error("固定区域检查需要有分镜的制作任务");
            if (args.fixed_region.end_frame - args.fixed_region.first_frame > 3000)
              throw Error("固定区域检查窗口最多 3000 帧");
            if (checks.includes(regionCheck)) throw Error("固定区域检查由工作台生成，请移除同名验收项");
            checks.push(regionCheck);
          }
          if ((args.fixed_region || args.self_check_profile) && checks.length + (args.self_check_profile ? newSelfChecks().rules.length : 0) > 50)
            throw Error("含自动检查在内最多 50 条验收项");
          const [settingsRow] = await db.select().from(schema.settings).where(eq(schema.settings.key, "app_preferences"));
          const runIntentDefault = parsePreferences(settingsRow?.value).default_run_intent;
          const pack: TaskPackObject = { ...basePack, checks, check_scope: "run",
            ...(args.require_batch_review && { require_batch_review: true }), index: {
            ...asRecord(basePack.index), checks_total: checks.length, checks_by_capability: [],
          }, run_intent: runIntentDefault };
          if(args.shot_bindings) {
            if(voice)throw Error("配音单不接收镜头绑定");
            pack.shot_bindings=await freezeShots(ctx.paths.root,pack,args.shot_bindings);
          }
          if(plan)pack.production_handoff=plan;
          else delete pack.production_handoff;
          // Only read a bounded projection of completed plans at creation.
          // Never let activity on other projects change a frozen handoff.
          const direction = directionSchema.safeParse(pack.visual_direction).data;
          const goal = String(asRecord(pack.project)?.goal ?? "");
          const styles = asRecord(pack.brief)?.styles;
          const pinned = Array.isArray(styles) && styles.some(item=>asRecord(item)?.source === "stack");
          if (direction && direction.axes.length >= 3 && pack.scenes.length && args.voice_version_id === undefined &&
              !pinned && !pack.stage_style && !pack.resource_workflow && !/同系列|沿用|延续|统一风格|固定栏目/.test(goal)) {
            const runs = schema.runs;
            const recent = await db.select({project_id:runs.projectId,
              raw:sql<string | null>`case when json_valid(${runs.taskPackJson}) then json_extract(${runs.taskPackJson}, '$.visual_direction') end`,
            }).from(runs).where(and(eq(runs.status,"done"),sql`${runs.projectId} <> ${args.project_id}`,
              sql`${runs.outputsJson} <> '[]'`,sql`not (${isSketchRun})`))
              .orderBy(desc(runs.finishedAt),desc(runs.id)).limit(12);
            const known = recent.flatMap(row => {
              if (!row.raw?.startsWith("{")) return [];
              let raw: unknown;
              try { raw = JSON.parse(row.raw); } catch { return []; }
              const parsed = directionSchema.safeParse(raw).data;
              return parsed ? [{project_id:row.project_id,direction:parsed}] : [];
            });
            const shots = pack.scenes.map(s=>({keep:String(asRecord(asRecord(s)?.constraints)?.keep ?? "")}));
            direction.repeated = compareDirections(direction,goal,shots,known);
            pack.visual_direction = direction;
            if (pack.brief) pack.brief = {...asRecord(pack.brief), direction};
          }
          if (args.fixed_region) pack.fixed_region = args.fixed_region;
          if (args.self_check_profile) {
            if (runIntentDefault !== "pretrain" || args.voice_version_id !== undefined || !basePack.scenes.length)
              throw new Error("新闻自检只可在带冻结分镜的调试制作单启用");
            pack.self_check = {...newSelfChecks(),run_key:crypto.randomUUID()};
          }
          if (args.voice_version_id !== undefined) {
            const versions = schema.projectVersions;
            const [version] = await db.select().from(versions).where(and(eq(versions.id, args.voice_version_id), eq(versions.projectId, args.project_id)));
            if (!version?.script.trim()) throw new Error("未找到可配音的文案版本");
            pack.voice_version_id = version.id;
            pack.project = { ...asRecord(basePack.project), version: version.versionNo, script: version.script };
            pack.scenes = [];
            delete pack.story_event_track;delete pack.story_event_track_warning;
            delete pack.review_feedback;
            pack.index = { ...asRecord(pack.index), scenes: [] };
          }
          if(args.voice_version_id===undefined&&pack.scenes.length){
            const {state}=await readDesignLatest(ctx,args.project_id);
            if(state.story_event_track){
              const sceneList=pack.scenes.map(raw=>{const s=asRecord(raw);return {id:String(s?.id??""),dur:Number(s?.dur)}});
              pack.story_event_track=freezeStoryEventTrack(state.story_event_track,
                typeof asRecord(pack.project)?.version==="number"?Number(asRecord(pack.project)?.version):undefined,
                Number(pack.fps),sceneList,state.script_relation_graph);
              delete pack.story_event_track_warning;
            }
            const graph=state.script_relation_graph;
            const render=graph&&freezeRenderRelations(graph,asRecord(pack.project)?.version,pack.fps,pack.scenes);
            if(render)pack.render_relations=render;
            if(state.performance_plan){
              await verifyPerformanceAssets(ctx,state.performance_plan);
              const planned=freezePerformancePlan(state.performance_plan,asRecord(pack.project)?.version,pack.fps,pack.scenes);
              pack.scenes=pack.scenes.map(raw=>{const s=asRecord(raw);return s&&typeof s.id==="string"&&Object.hasOwn(planned,s.id)?{...s,performance_assets:planned[s.id]}:raw;});
            }
          }
          if (!pack.scenes.length && args.voice_version_id === undefined) {
            const reason = args.scene_skip_reason?.trim();
            if (!reason || !/[\p{L}\p{N}]/u.test(reason) || /^(?:无|暂无|跳过|略|不需要|跳过场景规划|无需场景规划|test|none|n\/a)$/i.test(reason))
              throw new Error("项目还没有场景。请先录入分镜，确实无需分镜时请写明跳过场景规划的具体理由（scene_skip_reason）。");
            pack.scene_skip_reason = reason;
          }
          const [existing] = await db.select({ count: sql<number>`count(*)` })
            .from(schema.runs)
            .where(and(eq(schema.runs.projectId, args.project_id), sql`not (${isSketchRun})`));
          const productionCount = existing?.count ?? 0;
          const title = args.title.trim() || `${pack.title} · 执行单 #${productionCount + 1}`;
          // 冻结要求、领取一次性评价和生成批注必须同时成功。
          const { row, presetCount } = db.transaction(tx => {
            const row = tx
              .insert(schema.runs)
              .values({
                projectId: args.project_id,
                title,
                taskPackJson: JSON.stringify(pack),
                status: "pending",
              })
              .returning({ id: schema.runs.id }).get();
            if (!row) throw new Error("createRun: insert returned no rows");
            // 标记载荷转预置批注：遍历快照全部场景 marks，带 prompt 或 skillId 的各生成一条
            //（address=场景.标记名、text=标记备注、kind=change、status=open、origin=preset、sourceMark=标记名）；
            // 两个字段都没带的普通标记不生成批注
            let presetCount = 0;
            for (const scRaw of pack.scenes) {
              const sc = asRecord(scRaw);
              if (!sc || typeof sc.id !== "string") continue;
              const marksArr = Array.isArray(sc.marks) ? sc.marks : [];
              for (const mRaw of marksArr) {
                const m = asRecord(mRaw);
                if (!m || typeof m.name !== "string") continue;
                const prompt = typeof m.prompt === "string" ? m.prompt : "";
                const skillId = typeof m.skillId === "string" ? m.skillId : "";
                if (!prompt && !skillId) continue;
                tx.insert(schema.annotations).values({
                  projectId: args.project_id,
                  runId: row.id,
                  batchId: null,
                  outputLabel: "",
                  address: `${sc.id}.${m.name}`,
                  kind: "change",
                  text: typeof m.note === "string" ? m.note : "",
                  prompt,
                  skillId,
                  origin: "preset",
                  sourceMark: m.name,
                  status: "open",
                  reqVersion: 1,
                  handledReqVersion: 0,
                }).run();
                presetCount += 1;
              }
            }
            for (const item of pack.review_feedback ?? []) {
              const claimed = tx.update(schema.reviews).set({ nextSceneId: null })
                .where(and(eq(schema.reviews.id, item.review_id), eq(schema.reviews.projectId, args.project_id),
                  sql`${schema.reviews.nextSceneId} IS NOT NULL`)).returning({ id: schema.reviews.id }).get();
              if (!claimed) throw new Error("评价已更新，请刷新后再创建制作单");
              tx.insert(schema.annotations).values({
                projectId: args.project_id, runId: row.id, batchId: null, outputLabel: "",
                address: item.moment || item.scene_id, kind: "change", text: item.change_needed,
                prompt: [item.problem && "问题：" + item.problem, item.keep && "保留：" + item.keep,
                  "复核：" + item.verify].filter(Boolean).join("\n"),
                skillId: "", origin: "preset", sourceMark: "review-" + item.review_id,
                status: "open", reqVersion: 1, handledReqVersion: 0,
              }).run();
            }
            return { row, presetCount };
          });
          ctx.invalidateQueries();
          return { id: row.id, title, pack, presetCount };
        },
        (r) => ({
          targetId: r.id,
          targetLabel: r.title,
          // 只记快照摘要与计数，任务包全文不入日志
          detail: `任务包快照：${r.pack.scenes.length} 场景、${r.pack.checks.length} 条 checks、经验带入 ${Array.isArray(r.pack.lessons) ? r.pack.lessons.length : 0} 条、失败警告 ${Array.isArray(r.pack.knownFailures) ? r.pack.knownFailures.length : 0} 条${r.presetCount > 0 ? `、带载荷标记转预置批注 ${r.presetCount} 条` : ""}；状态：待领取` +
            (r.pack.scene_skip_reason ? "；跳过场景规划：" + r.pack.scene_skip_reason : ""),
        }),
      ).then(async ({ id, title, pack }) => ({ id, title, resource_push:recommend(ctx,args.project_id,JSON.stringify(pack)),
        ...(args.keyword_hints ? await keywordHints(ctx,args.project_id,keywordGoal(pack,title),args.keyword_hints) : {}),
        ...(pack.diffusion?{chain:makeChainSummary(await getRunRow(ctx,id))}:{}) }));
    },
  }),

  listRuns: defineAction({
    readOnly: true,
    description:
      "列出执行单（可按执行单编号、项目、状态筛选），含任务包快照摘要（场景数/设计系统/checks）、漂移状态 drift（快照指纹与项目当前规划指纹比对：same 一致 / drifted 规划已变更 / unknown 不可判定，纯派生展示）与全量快照 JSON，按时间倒序。view=recent 在筛选后只查询最近五张；view=dashboard 仅当前项目最近五张、各项目最新制作单及全局未办结项，且不下发快照全文。不开启 view 时保持原查询行为。",
    request: z.object({
      run_id: z.number().int().positive().optional(),
      project_id: z.number().int().positive().optional(),
      view: z.enum(["recent", "dashboard"]).optional(),
      include_review_boundaries: z.literal(true).optional(),
      purpose: z.enum(["production", "sketch"]).optional(),
      status: z
        .enum(["pending", "claimed", "running", "done", "failed"])
        .optional(),
    }),
    response: z.object({ runs: z.array(runOutSchema), review_boundaries: z.array(z.object({
      from:z.string(),to:z.string(),from_title:z.string(),to_title:z.string(),frame:z.number().int().nonnegative(),
      previous:z.string(),current:z.string().nullable(),
    })).optional() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const annotations = schema.annotations;
      const runs = schema.runs;
      // For picker mode, filter purpose before LIMIT; malformed legacy JSON is production, like runPurpose().
      const purposeFilter = args.purpose === "sketch" ? isSketchRun
        : args.purpose === "production" ? sql`not (${isSketchRun})` : undefined;
      const dashboard = args.view === "dashboard";
      const recent = args.view === "recent";
      const latestProduction = db.select({ id: sql<number>`max(${runs.id})` })
        .from(runs).where(sql`not (${isSketchRun})`).groupBy(runs.projectId);
      const awaitingReview = db.select({ id: annotations.runId }).from(annotations)
        .where(eq(annotations.status, "addressed"));
      const projectRecent = args.project_id === undefined ? undefined : db.select({ id: runs.id })
        .from(runs).where(and(eq(runs.projectId, args.project_id), purposeFilter,
          args.status ? eq(runs.status, args.status) : undefined)).orderBy(desc(runs.id)).limit(RECENT_RUN_PICKER_LIMIT);
      const dashboardScope = dashboard ? or(
        projectRecent ? inArray(runs.id, projectRecent) : undefined,
        inArray(runs.id, latestProduction),
        inArray(runs.status, ["pending", "claimed", "running"]),
        inArray(runs.id, awaitingReview),
      ) : undefined;
      const runFilter = and(
        args.run_id !== undefined ? eq(runs.id, args.run_id) : undefined,
        !dashboard && args.project_id !== undefined ? eq(runs.projectId, args.project_id) : undefined,
        args.status !== undefined ? eq(runs.status, args.status) : undefined,
        purposeFilter,
        dashboardScope,
      );
      const query = db.select({ run: runs, projectName: schema.projects.name })
        .from(runs).leftJoin(schema.projects, eq(runs.projectId, schema.projects.id))
        .where(runFilter).orderBy(desc(runs.id)).$dynamic();
      const rows = await (recent ? query.limit(RECENT_RUN_PICKER_LIMIT) : query);
      if (!rows.length) return { runs: [] };
      const dashboardDetailIds = new Set(dashboard && projectRecent ? (await projectRecent).map(({ id }) => id) : []);

      const matchingRunIds = db.select({ id: runs.id }).from(runs).where(runFilter).orderBy(desc(runs.id)).$dynamic();
      const annRows = await db.select({
        runId: annotations.runId, status: annotations.status, origin: annotations.origin, prompt: annotations.prompt,
        reqVersion: annotations.reqVersion, handledReqVersion: annotations.handledReqVersion,
      }).from(annotations).where(runFilter || recent
        ? inArray(annotations.runId, recent ? matchingRunIds.limit(RECENT_RUN_PICKER_LIMIT) : matchingRunIds)
        : undefined);
      const countsByRun = new Map(rows.map(({ run }) => [run.id, { open: 0, addressed: 0, total: 0, blocking: 0 }]));
      for (const a of annRows) {
        const c = countsByRun.get(a.runId);
        if (!c) continue;
        c.total += 1;
        if (a.status === "open") c.open += 1;
        if (a.status === "addressed") c.addressed += 1;
        if (annotationBlocking(a)) c.blocking += 1;
      }
      // 漂移检测（纯派生）：每个涉及项目即时组包算当前规划指纹（同项目只组一次），
      // 与各执行单快照指纹比对；项目已删除/组包失败则该项目执行单记 unknown，不拦截任何操作。
      const currentFpByProject = new Map<number, { library: string | null; scoped: string | null }>();
      for (const pid of new Set(rows.filter(({ run }) => runPurpose(run.taskPackJson) === "production").map(({ run }) => run.projectId))) {
        try {
          const pack = await buildPackObject(ctx, pid);
          currentFpByProject.set(pid, { library: packFingerprint(pack), scoped: packFingerprint(pack, []) });
        } catch { /* 项目不存在或当前规划不可读 */ }
      }
      const driftOf = (r: RunRow): "same" | "drifted" | "unknown" => {
        let snapshot: unknown = null;
        try {
          snapshot = JSON.parse(r.taskPackJson) as unknown;
        } catch {
          snapshot = null;
        }
        const scoped = asRecord(snapshot)?.check_scope === "run";
        const recorded = currentFpByProject.get(r.projectId);
        const current = scoped ? recorded?.scoped : recorded?.library;
        const snapFp = snapshot ? packFingerprint(snapshot, scoped ? [] : undefined) : null;
        if (!current || !snapFp) return "unknown";
        return current === snapFp ? "same" : "drifted";
      };
      const selected = args.include_review_boundaries && args.run_id !== undefined ? rows[0]?.run : undefined;
      const reviewBoundaries = selected ? performanceBoundaries(selected.taskPackJson,
        await db.select({id:schema.scenes.id,slug:schema.scenes.slug,intent:schema.scenes.intent,motion:schema.scenes.motion,carryJson:schema.scenes.carryJson})
          .from(schema.scenes).where(eq(schema.scenes.projectId, selected.projectId))) : undefined;
      return {
        ...(reviewBoundaries && { review_boundaries:reviewBoundaries }),
        runs: rows.map(({ run, projectName }) => {
          const entry = runOut(
            run,
            projectName ?? "(已删除项目)",
            countsByRun.get(run.id)!,
            driftOf(run),
          );
          if (!dashboard) return entry;
          if (dashboardDetailIds.has(entry.id)) return { ...entry, task_pack_json: "" };
          // Global rows are only queue/drift pointers: return their computed workflow and counts,
          // but do not cache their step history, batch outputs or snapshots on the client.
          return { ...entry, task_pack_json: "", steps: [], outputs: [], batches: [], check_results: [], checks: [] };
        }),
      };
    },
  }),

  queueSketchRender: defineAction({
    description: "先用 listSketches 获取 render_args。将指定草图版本冻结交给 Codex，在同项目建立独立的草图输出执行单。相同版本重复提交返回原目标。",
    request: z.object({
      project_id: z.number().int().positive(), sketch_id: designId, design_revision: z.number().int().positive(),
    }),
    response: z.object({ run_id: z.number(), key: stepPlanSchema.shape.key, reused: z.boolean() }),
    async handler(ctx, args): Promise<{run_id:number;key:string;reused:boolean}> {
      const { sketch, ...request } = await readDesignSketch(ctx, args.project_id, args.sketch_id, args.design_revision);
      if (!sketch.keyframes.some(frame => frame.shapes.length)) throw new Error("指定草图修订 "+args.design_revision+" 没有元素，无法渲染；用 listSketches 获取当前可渲染版本的 render_args");
      const db = ctx.db<typeof schema>();
      const runs = await db.select().from(schema.runs).where(eq(schema.runs.projectId, args.project_id)).orderBy(desc(schema.runs.id));
      for (const run of runs) {
        const prior = parseRunSteps(run.stepsJson).find(step => step.sketch_request?.sketch_id === args.sketch_id &&
          step.sketch_request.design_revision === args.design_revision);
        if (prior && run.status !== "failed") return { run_id:run.id, key:prior.key, reused:true };
      }
      return audited(ctx, { module:"run", action:"提交草图渲染", targetType:"run", targetId:null }, async () => {
        const key = `sketch-${crypto.randomUUID()}`;
        const now = new Date();
        const note = `用户提交 ${request.keyframe_count} 张关键帧 · 草图修订 ${request.design_revision}。用 getSketchRenderRequest 读取冻结草图。`;
        const steps = runStepsSchema.parse([{
          key, title:`渲染草图 · ${request.title}`, tool:"Codex", sketch_request:request, note,
          updates:[{at:now.toISOString(),status:"pending",tool:"Codex",note}], updated_at:now.toISOString(),
        }]);
        const [row] = await db.insert(schema.runs).values({projectId:args.project_id, title:`草图输出 · ${request.title}`,
          taskPackJson:JSON.stringify({purpose:"sketch",check_scope:"run",checks:[],master_review:masterPolicy,
            basic_element_motion:basicElementMotion,
            project:{id:args.project_id,goal:"按用户提交的草图版本制作预演"},
            scenes:[{id:"sketch",title:request.title,dur:sketchRenderFrames(sketch)}],fps:sketch.fps,sketch_editable_frames:sketch.frames}),
          stepsJson:JSON.stringify(steps),updatedAt:now}).returning({id:schema.runs.id});
        if (!row) throw new Error("无法建立草图输出执行单");
        ctx.invalidateQueries();
        return {run_id:row.id,key,reused:false};
      }, result => ({targetId:result.run_id,detail:`${request.title} · 修订 ${request.design_revision}`}));
    },
  }),

  getSketchRenderRequest: defineAction({
    readOnly: true,
    description: "按执行单与小目标读取提交时冻结的关键帧草图。坐标为画面百分比，锁定项需在渲染中保留。",
    request: z.object({run_id:z.number().int().positive(),key:stepPlanSchema.shape.key}),
    response: sketchSubmissionSchema.extend({sketch:sketchDocumentSchema}),
    async handler(ctx,args) {
      const run = await getRunRow(ctx,args.run_id);
      const request = parseRunSteps(run.stepsJson).find(step => step.key === args.key)?.sketch_request;
      if (!request) throw new Error("小目标没有草图渲染请求");
      return readDesignSketch(ctx,run.projectId,request.sketch_id,request.design_revision);
    },
  }),

  listSketchRenders: defineAction({
    readOnly: true,
    description: "列出同项目某张草图的最近输出及对应冻结版本。",
    request: z.object({project_id:z.number().int().positive(),sketch_id:designId}),
    response: z.object({renders:z.array(z.object({run_id:z.number(),revision:z.number(),status:stepStatusSchema,
      output:runOutputSchema.nullable()}))}),
    async handler(ctx,args) {
      const runs = await ctx.db<typeof schema>().select().from(schema.runs)
        .where(eq(schema.runs.projectId,args.project_id)).orderBy(desc(schema.runs.id));
      return {renders:runs.flatMap(run => {
        if (runPurpose(run.taskPackJson) !== "sketch") return [];
        const step = parseRunSteps(run.stepsJson).find(item => item.sketch_request?.sketch_id === args.sketch_id);
        if (!step?.sketch_request) return [];
        const output = parseRunBatches(run.batchesJson).at(-1)?.outputs.find(item => /\.(mp4|webm)$/i.test(item.ref));
        return [{run_id:run.id,revision:step.sketch_request.design_revision,status:run.status==="failed" ? "failed" as const : step.status,output:output ?? null}];
      }).slice(0,10)};
    },
  }),

  getRunBrief: defineAction({
    readOnly: true,
    description: "只返回接手执行单所需的当前目标、谁来推进、最新批次、决定摘要与批注要求版本。指定 scene_id 时按需读取该场的冻结规划。不会推进批注游标。",
    request: z.object({ run_id: z.number().int().positive(), scene_id: z.string().min(1).max(160).optional(), contact_goal: motionStepKeySchema.optional(), auto_guidance:z.boolean().optional() }),
    response: z.object({
      run_id: z.number(), project_id: z.number(), title: z.string(), goal: z.string(), workflow: workflowSchema,
      resource_push:resourcePushSchema.optional(), inferred_stage:z.string().optional(),
      stage_style:z.object({stage:styleStageSchema,rules:z.array(stageStyleRuleSchema)}).optional(),
      planning: z.object({
        frozen_scenes:z.number(), current_scenes:z.number(), changed:z.boolean().optional(), skip_reason:z.string().optional(),
        first_scene:z.string().optional(), scene_guides:z.number(), script_references:z.number(),
        next:z.string(),
      }),
      creative_intent: creativeIntent.optional(),
      delivery:deliverySummary.optional(),
      creative_path_snapshot:pathSummarySchema.optional(),
      creative_requirements:creativeRequirements.optional(),
      resource_workflow: frozenResourceWorkflowSummary.optional(),
      style_summary: styleSummarySchema.optional(),
      selected_style: selectedStyleSchema.optional(),
      master_review: masterReviewSchema.optional(),
      story_event_track: storyEventSummarySchema.optional(),
      contact_handoff: motionHandoffSchema.optional(),
      capability_matching: capabilityStepViewSchema.optional(),
      capability_acceptance: z.object({required:z.number(),recorded:z.number(),preview_recorded:z.number().optional(),
        missing:z.array(z.object({goal:z.string(),need:z.string(),subject:z.string(),outcome:z.string()}))}).optional(),
      capability_planning_hint: z.string().optional(),
      risk_trials:z.object({pending:z.number().int().nonnegative(),items:z.array(z.object({key:z.string(),scene_id:z.string(),question:z.string(),start_frame:z.number(),end_frame:z.number(),status:z.enum(["pending","failed","passed"])})).max(8)}).optional(),
      progress: z.object({ complete: z.number(), total: z.number(), current: z.object({ key: z.string(), title: z.string(), tool: z.string(),
        note: z.string(), evidence: z.string(), progress: stepProgressSchema.optional() }).nullable(),
        next: z.object({ key: z.string(), title: z.string(), tool: z.string() }).optional() }),
      require_batch_review: z.literal(true).optional(),
      review_state: z.enum(["mismatch", "late"]).optional(),
      latest_batch: z.object({ id: z.string(), asset: runOutputSchema.nullable(), checked: z.number(), manual: z.number(), failed: z.number() }).nullable(),
      decisions: z.array(decisionSchema.extend({ goal: z.string() })), omitted_decisions: z.number(),
      sketch_requests: z.array(sketchSubmissionSchema.extend({key:z.string(),status:stepStatusSchema})),
      design_pools: z.array(z.object({
        goal: z.string(), pool: poolKindSchema, elements: z.array(z.string()), reported: z.boolean(),
        basis: z.enum(["planning", "batch"]), conclusion: z.string().optional(),
      })),
      annotations: z.array(z.object({ id: z.number(), req_version: z.number(), status: z.string(), address: z.string(), frame: z.number().nullable(),
        text: z.string(), truncated: z.boolean(), design_resources: annotationDesignResourcesSchema, design_paper: annotationPaperSchema.optional(), director_reference: directorReferenceSchema.optional() })), omitted_annotations: z.number(),
      scene: z.object({ first_frame: z.number(), fps: z.number(), plan: z.record(z.string(), z.unknown()) }).optional(),
    }),
    async handler(ctx, args) {
      const run = await getRunRow(ctx, args.run_id);
      const db = ctx.db<typeof schema>();
      const steps = parseRunSteps(run.stepsJson);
      const { current, waiting, failed, complete, total, leaves } = goalSummary(steps);
      const rows = await db.select().from(schema.annotations).where(eq(schema.annotations.runId, args.run_id)).orderBy(asc(schema.annotations.id));
      const unresolved = rows.filter(row => row.status !== "resolved" || annotationStaleHandled(row));
      const blocking = unresolved.filter(annotationBlocking);
      const batch = parseRunBatches(run.batchesJson).at(-1);
      const decisions = steps.flatMap(step => (step.decisions ?? []).map(decision => ({ ...decision, goal: step.key })))
        .sort((a, b) => a.at.localeCompare(b.at));
      const pools = steps.flatMap(step => stepPools(step).map(record => ({ goal: step.key, ...record })))
        .sort((a, b) => (a.reported_at ?? a.activation.at).localeCompare(b.reported_at ?? b.activation.at));
      let pack: Record<string, unknown> | null = null;
      try { pack = asRecord(JSON.parse(run.taskPackJson)); } catch { /* 兼容旧快照 */ }
      let scene;
      if (args.scene_id) {
        let start = 0;
        for (const item of Array.isArray(pack?.scenes) ? pack.scenes : []) {
          const plan = asRecord(item);
          if (plan?.id === args.scene_id) {
            scene = { first_frame: start, fps: typeof pack?.fps === "number" ? pack.fps : 30,
              plan: sceneWithFeedback(pack, plan) };
            break;
          }
          if (typeof plan?.dur === "number") start += plan.dur;
        }
        if (!scene) throw new Error(`执行单没有场景「${args.scene_id}」`);
      }
      const active = run.status === "done" || run.status === "failed" ? undefined : current ?? failed ?? waiting;
      const delivery = workflowDelivery(run, batch);
      const workflow = runWorkflow(run.status, steps, blocking.length, unresolved.filter(row => row.status === "addressed").length, delivery, run.failureReason);
      const next = workflow.phase === "queued" ? leaves.find(step => step.status === "pending" && step.sketch_request) ??
        leaves.find(step => effectiveStepStatus(step, steps) === "pending" && motionHandoff(step, steps)?.state !== "blocked") : undefined;
      const resultCount = (result: "pass" | "manual" | "fail") => batch?.checks?.filter(check => check.result === result).length ?? 0;
      const frozen=Array.isArray(pack?.scenes)?pack.scenes:[];
      const s=schema.scenes;
      const sceneRows=db.select({id:s.slug,dur:s.durFrames,title:s.title,why:s.intent,motion:s.motion,
        sound:s.sound,camera:s.camera,style:s.style,style_ref:s.styleRef,material:s.material}).from(s)
        .where(eq(s.projectId,run.projectId)).orderBy(asc(s.sortOrder),asc(s.id)).all();
      const currentScenes=sceneRows.length;
      // Only flag observed differences. A partial match is not proof of complete equivalence.
      const requirements=creativeRequirements.safeParse(pack?.creative_requirements).data;
      const frozenIntent=creativeIntent.safeParse(pack?.creative_intent).data;
      const currentProject=db.select({raw:schema.projects.imaginationJson,goal:schema.projects.goal,name:schema.projects.name,fps:schema.projects.fps,formats:schema.projects.formatsJson}).from(schema.projects)
        .where(eq(schema.projects.id,run.projectId)).get();
      const intentChanged=!!currentProject && (frozenIntent?.revision!==adoptedIntent(currentProject.raw)?.revision ||
        requirements?.revision!==explicitRequirements(currentProject.raw)?.revision);
      const currentVersion=db.select({version:schema.projectVersions.versionNo}).from(schema.projectVersions)
        .where(eq(schema.projectVersions.projectId,run.projectId)).orderBy(desc(schema.projectVersions.versionNo)).limit(1).get()?.version;
      const frozenProject=asRecord(pack?.project);
      const scriptChanged=typeof frozenProject?.version==="number" && currentVersion!==frozenProject.version;
      const settingsChanged=!!currentProject && !!pack && (currentProject.goal!==frozenProject?.goal ||
        currentProject.name!==pack.title || currentProject.fps!==pack.fps ||
        stableStringify(parseFormats(currentProject.formats))!==stableStringify(pack.formats));
      const changed=!pack?.voice_version_id && pack?.purpose!=="sketch" && (scriptChanged || settingsChanged || intentChanged || currentScenes!==frozen.length ||
        sceneRows.some((item,i)=>Object.entries(item).some(([key,value])=>{
          const prior=asRecord(frozen[i])?.[key];
          // The new style_ref is optional in frozen packs; an unset live value is not a change.
          return key==="style_ref"?(prior??"")!==(value??""):prior!==value;
        })));
      const firstScene=asRecord(frozen[0])?.id;
      const references=asRecord(pack?.script_layout)?.references;
      const skip=typeof pack?.scene_skip_reason==="string" ? pack.scene_skip_reason : undefined;
      const planning={
        frozen_scenes:frozen.length,current_scenes:currentScenes,...(changed && {changed:true}),
        ...(skip && {skip_reason:skip}),
        ...(typeof firstScene==="string" && {first_scene:firstScene}),
        scene_guides:frozen.reduce((n,s)=>n+(Array.isArray(s?.guides)?s.guides.length:0),0),
        script_references:Array.isArray(references)?references.length:0,
        next:pack?.voice_version_id?"配音单按指定文案处理":pack?.purpose==="sketch"?"按冻结草图预演":
          scriptChanged?"项目文稿版本已变化。旧单保留冻结文稿；按新稿制作请重新建单。":
          settingsChanged?"项目目标或规格已变化。旧单保留冻结要求；使用新规划请重新建单。":
          intentChanged?"项目构思已变化。旧单保留原意图，采用新方向请重新建单。":
          changed && frozen.length?"项目分镜已变化。旧单仍用冻结场景，按新规划制作需重新建单。":
          frozen.length?"用 context --run "+run.id+" --scene <场景ID> 读该镜意图与指南，--full 查看文案挂载。":
          currentScenes?"原执行单没有冻结场景，当前规划已补录。用 listScenes 查看，后续制作请重新建单。":
          skip?"按已登记的跳过理由执行。若已有分镜，请在交付时附 shots.md。":
          "旧执行单没有场景或跳过理由。已有分镜文件时用 importRunStoryboard 补录。",
      };
      const goal = asRecord(pack?.project)?.goal;
      const selectedStyle = selectedStyleSchema.safeParse(pack?.selected_style).data
        ?? resolveSelectedStyle(ctx,(asRecord(asRecord(pack?.diffusion)?.fields)?.style as {ref?:string}|undefined)?.ref);
      const resourceWorkflow = frozenResourceWorkflowSummary.safeParse(pack?.resource_workflow).data;
      const contactGoal = args.contact_goal ? leaves.find(step => step.key === args.contact_goal && step.motion_step_key)
        : [active, ...leaves].find(step => step?.motion_step_key && effectiveStepStatus(step, steps) !== "completed");
      if (args.contact_goal && !contactGoal) throw new Error("该目标未绑定动作触地帧");
      const contact_handoff = contactGoal && motionHandoff(contactGoal, steps);
      const sketch_requests = leaves.flatMap(step => step.sketch_request ? [{...step.sketch_request,key:step.key,status:step.status}] : []);
      const inferred_stage=args.auto_guidance ? runStage({
        workflow,progress:{current:active,next},annotations:unresolved,latest_batch:batch,
      }) : undefined;
      const phase=styleStageSchema.safeParse(inferred_stage).data;
      const rules=phase && stageStyleSnapshotSchema.safeParse(pack?.stage_style).data?.[phase];
      const trials=steps.flatMap(step=>{
        const p=step.technical_plan?.probe,scene_id=step.capability_plan?.scene_id;
        if(!p?.review_required||!scene_id)return [];
        const state=step.technical_probes?.at(-1)?.review?.result;
        return [{key:step.key,scene_id,question:p.question,start_frame:p.start_frame,end_frame:p.end_frame,
          status:state==="pass"?"passed" as const:state==="fail"?"failed" as const:"pending" as const}];
      }).sort((a,b)=>Number(a.status==="passed")-Number(b.status==="passed"));
      return { ...(trials.length&&{risk_trials:{pending:trials.filter(t=>t.status!=="passed").length,items:trials.slice(0,8)}}), ...(args.auto_guidance && {resource_push:active?.resource_push ?? recommend(ctx,run.projectId,run.taskPackJson,active ?? next)}), ...(inferred_stage && {inferred_stage}), ...(phase && rules?.length && {stage_style:{stage:phase,rules}}),
        run_id: run.id, project_id: run.projectId, title: run.title, goal: typeof goal === "string" ? goal.slice(0, 220) : "",
        ...(pack?.require_batch_review === true && { require_batch_review: true as const }),
        ...(selectedStyle && { selected_style: selectedStyle }),
        ...(run.status === "done" && batch && !delivery ? { review_state: "mismatch" as const }
          : isLateReview(run.finishedAt?.toISOString(), batch?.reviewed_at) ? { review_state: "late" as const } : {}),
        ...stageSummary(pack), ...masterReview(pack, delivery, scene?.plan, run.status),
        story_event_track:summarizeStoryEventTrack(pack?.story_event_track,args.scene_id),planning, workflow, ...(resourceWorkflow && { resource_workflow: resourceWorkflow }),
        ...(frozenIntent && {creative_intent:compactCreativeReference(frozenIntent,"context --run "+run.id+" --full")}),
        ...frozenPath(pack),...frozenDelivery(pack),
        ...(requirements && {creative_requirements:compactCreativeReference(requirements,"context --run "+run.id+" --full")}),
        progress: { complete, total, current: active ? { key: active.key, title: active.title, tool: active.tool, note: active.note.slice(0, 260),
          evidence: active.evidence, progress: active.progress } : null, ...(next ? { next: { key: next.key, title: next.title, tool: next.tool } } : {}) },
        latest_batch: batch ? { id: batch.id, asset: batch.outputs.find(output => /\.(mp4|webm)$/i.test(output.ref)) ?? batch.outputs[0] ?? null,
          checked: resultCount("pass"), manual: resultCount("manual"), failed: resultCount("fail") } : null,
        ...(contact_handoff && { contact_handoff }),
        capability_acceptance: capabilityAcceptanceProgress(run,batch),
        capability_matching: active || next ? stepCapabilityContext((active ?? next)!) : undefined,
        ...(!steps.length && !["done","failed"].includes(run.status) && {capability_planning_hint:
          "先独立判断镜头需要什么，按需用 matchCapabilityNeeds 查现有契约或自行实现。选用 planRunSteps.capability_plan 时遵守对应证据要求。"}),
        decisions: decisions.slice(-2), omitted_decisions: Math.max(0, decisions.length - 2), sketch_requests,
        design_pools: pools.filter((record, i) => !pools.slice(i + 1).some(later => later.activation.pool === record.activation.pool)).map(({ goal, activation, result }) => ({
          goal, pool: activation.pool, elements: activation.elements.map(element => element.id), reported: !!result,
          basis: activation.batch ? "batch" as const : "planning" as const, conclusion: result?.conclusion,
        })),
        annotations: [...blocking, ...unresolved.filter(row => !annotationBlocking(row))].slice(0, 3).map(row => ({
          id: row.id, req_version: row.reqVersion, status: row.status, address: row.address,
          frame: parsedAudioAnchor(row.anchorJson)?.frame ?? parsedAnchor(row.anchorJson)?.frame ?? null,
          text: (row.origin === "preset" && row.sourceMark.startsWith("review-")
            ? [row.text, row.prompt].join("\n") : row.text || row.prompt).slice(0, 240),
          design_resources: parsedAnnotationResources(row.designResourcesJson),
          design_paper: parsedAnnotationPaper(row.designPaperJson),
          director_reference: parsedDirectorReference(row.directorReferenceJson),
          truncated: Math.max(row.text.length, row.prompt.length) > 240 || !!(row.text && row.prompt && row.text !== row.prompt),
        })), omitted_annotations: Math.max(0, unresolved.length - 3), ...(scene ? { scene } : {}),
      };
    },
  }),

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
    response: okResponse.extend({ claimed_at: z.iso.datetime().nullable(), resource_push:resourcePushSchema.optional(),chain:chainSummaryReceipt }),
    async handler(ctx, args) {
      return audited(ctx, { module: "run", action: "推进执行小目标", targetType: "run", targetId: args.run_id }, async () => {
        const row = await getRunRow(ctx, args.run_id);
        if (row.status !== "running" && row.status !== "claimed") throw new Error("请先领取并开始执行，终态目标只读");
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
        target.status = args.status;
        target.note = args.note;
        if (args.tool) target.tool = args.tool;
        if (args.evidence !== undefined) target.evidence = args.evidence;
        if (args.status === "running" && !target.resource_push?.length)
          target.resource_push = recommend(ctx,row.projectId,row.taskPackJson,target);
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
        return { ok: true as const, resource_push:target.resource_push, claimed_at: row.claimedAt?.toISOString() ?? null,
          chain:makeChainSummary({...row,stepsJson:persist.stepsJson}) };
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

  claimRun: defineAction({
    description:
      "领取执行单，填 run_id 或旧字段 id，必填 claimed_by（领取方）。自动记录领取时间，返回 resource_push 资源建议与本地 candidate_keywords 词表；keyword_hints=false 关闭，known_revision 可略去未变词表。只能从「待领取」推进。",
    request: z.object({
      ...runIdFields,
      claimed_by: z.string({error:"claimed_by 必须填写领取方名称"}),
      keyword_hints:keywordHintRequest,
    }).superRefine(validRunId),
    response: okResponse.extend({resource_push:resourcePushSchema,...keywordHintReceipt,chain:chainSummaryReceipt,selected_style:selectedStyleSchema.optional()}),
    async handler(ctx, args) {
      const runId=args.id??args.run_id!;
      let runTitle = "";
      return audited(
        ctx,
        {
          module: "run",
          action: "领取执行单",
          targetType: "run",
          targetId: runId,
        },
        async () => {
          if (!args.claimed_by.trim()) {
            throw new Error("领取执行单必须填写领取方 claimed_by");
          }
          const row = await getRunRow(ctx, runId);
          runTitle = row.title;
          if (row.status !== "pending") {
            throw new Error(
              `执行单当前状态是「${row.status}」，只有待领取的执行单可以领取`,
            );
          }
          const db = ctx.db<typeof schema>();
          await db
            .update(schema.runs)
            .set({
              status: "claimed",
              claimedBy: args.claimed_by.trim(),
              claimedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(schema.runs.id, runId));
          ctx.invalidateQueries();
          const steps = parseRunSteps(row.stepsJson);
          const next = steps.find(s=>s.status==="pending" && !steps.some(child=>child.parent_key===s.key));
          let goal=row.title;
          try{goal=keywordGoal(JSON.parse(row.taskPackJson),row.title);}catch{/* legacy invalid pack does not block advisory hint */}
          let selectedStyle;
          try{const pack=JSON.parse(row.taskPackJson);
            selectedStyle=pack?.selected_style??resolveSelectedStyle(ctx,pack?.diffusion?.fields?.style?.ref);
          }catch{/* 旧任务包损坏不拦领取 */}
          return { ok: true as const, ...(selectedStyle&&{selected_style:selectedStyle}), resource_push:recommend(ctx,row.projectId,row.taskPackJson,next),
            ...await keywordHints(ctx,row.projectId,[goal,next?.title].filter(Boolean).join(" "),args.keyword_hints),
            chain:makeChainSummary({...row,status:"claimed"}) };
        },
        () => ({
          targetLabel: runTitle,
          detail: `状态：待领取 → 已领取；领取方：${truncVal(args.claimed_by.trim())}`,
        }),
      );
    },
  }),

  startRun: defineAction({
    description: "开始执行一张已领取的执行单，填 run_id 或旧字段 id，自动记录开始时间。只能从「已领取」推进。",
    request: z.object(runIdFields).superRefine(validRunId),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const runId=args.id??args.run_id!;
      return audited(
        ctx,
        {
          module: "run",
          action: "开始执行",
          targetType: "run",
          targetId: runId,
          detail: "状态：已领取 → 执行中",
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const row = await getRunRow(ctx, runId);
          if (row.status !== "claimed") {
            throw new Error(
              `执行单当前状态是「${row.status}」，只有已领取的执行单可以开始`,
            );
          }
          const db = ctx.db<typeof schema>();
          await db
            .update(schema.runs)
            .set({ status: "running", startedAt: new Date(), updatedAt: new Date() })
            .where(eq(schema.runs.id, runId));
          ctx.invalidateQueries();
          return { ok: true };
        },
      );
    },
  }),

  completeRun: defineAction({
    description:
      "填 run_id 或旧字段 id。开启 require_batch_review 时须先验收最新批次。完成一张执行中的执行单并回写收据：摘要可由系统生成；省略产物和结果时只复用最新批次中有依据的记录；产物至少一项且须与最新批次匹配。check_results 必须逐项覆盖任务包快照里的全部 checks 且每项有 result（pass/fail），缺任何一项拒绝并指明缺项；失败或最新批次缺少通过证据时拒绝结单；另有协同批注闭环校验——本单存在 blocking 的未处理批注时禁止完成并点名条数（实时批注 open 恒阻断；预置批注带 prompt 的指令型 open 阻断、仅带 skillId 的强调型 open 不阻断），addressed 未 resolved 不拦；再加要求版本不变式：addressed/resolved 但 handled_req_version < req_version（处理针对旧版本要求）的批注同样阻断并点名 id 与当前 req_version。自动记录完成时间。",
    request: z.object({
      ...runIdFields,
      summary: z.string().optional(),
      from_batch_id: z.string().min(1).optional(),
      outputs: z.array(
        z.object({ label: z.string({error:"outputs 每项必须包含 label（给人看的名称）"}).min(1).describe("产物名称，必填"), ref: z.string().min(1).describe("产物引用，必填") }),
      ).optional(),
      check_results: z.array(
        z.object({
          check: z.string().min(1),
          result: z.enum(["pass", "fail"]),
          note: z.string(),
        }),
      ).optional(),
    }).superRefine(validRunId),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const runId=args.id??args.run_id!;
      let runTitle = "";
      let completed: { summary: string; outputsCount: number; pass: number; count: number; review: string };
      return audited(
        ctx,
        {
          module: "run",
          action: "完成执行单",
          targetType: "run",
          targetId: runId,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const row = await getRunRow(ctx, runId);
          runTitle = row.title;
          if (row.status !== "running") {
            throw new Error(
              `执行单当前状态是「${row.status}」，只有执行中的执行单可以完成`,
            );
          }
          const finalBatch = parseRunBatches(row.batchesJson).at(-1);
          if (args.from_batch_id && args.from_batch_id !== finalBatch?.id) {
            throw new Error("最新批次已变，请刷新后重新结单");
          }
          requireReviewedBatch(asRecord(JSON.parse(row.taskPackJson))?.require_batch_review === true, finalBatch);
          const required = snapshotInfo(row.taskPackJson).checks;
          const reusable = batchCloseout(finalBatch, required);
          const outputs = args.outputs ?? reusable.outputs;
          const checkResults = args.check_results ?? reusable.check_results;
          if (outputs.length === 0) throw new Error("完成执行单必须至少回写一项产物 outputs");
          const pass = checkResults.filter(c => c.result === "pass").length;
          const summary = args.summary?.trim()
            || `交付 ${outputs.length} 项产物；${checkResults.length ? `检查 ${pass}/${checkResults.length} 项通过` : "无额外检查项"}。`;
          if (frozenChecks(row.taskPackJson)) {
            const latest = parseRunBatches(row.batchesJson).filter(batch=>batch.full_timeline).at(-1);
            const checked = latest?.outputs.filter(output=>/\.mp4$/i.test(output.ref)) ?? [];
            const final = outputs.filter(output=>/\.(mp4|mov|webm|mkv|avi|m4v|ogv)$/i.test(output.ref));
            if(checked.length!==1 || final.length!==1 || checked[0]!.ref!==final[0]!.ref)
              throw Error("自检单必须先登记已完成复测的整片批次");
            await requireSelfCheck(ctx,runId,row.taskPackJson,final[0]!.ref);
          }
          const renderedRelations=await requireRenderReceipt(ctx,row.taskPackJson,row.id,outputs.map(o=>o.ref));
          const goals = parseRunSteps(row.stepsJson);
          const unfinished = goals.filter(step => !goals.some(child => child.parent_key === step.key) && effectiveStepStatus(step, goals) !== "completed");
          if (unfinished.length) throw new Error(`完成被拒：还有 ${unfinished.length} 个小目标未完成：${unfinished.map(step => step.title).join("、")}`);
          const covered = new Set(checkResults.map((c) => c.check));
          const missing = required.filter((c) => !covered.has(c));
          if (missing.length > 0) {
            throw new Error(
              `完成被拒：check_results 缺少 ${missing.length} 项验收结果：${missing.join("；")}`,
            );
          }
          // 协同批注闭环：还有 blocking 的未处理批注时禁止完成——AI 必须先追加重渲批次回应；
          // blocking 口径：实时批注 open 恒阻断；预置批注带 prompt（指令）open 阻断、仅带 skillId（强调）open 不阻断；
          // addressed（已重渲待人确认）不拦，那是等人的确认，不该卡住交付
          const db = ctx.db<typeof schema>();
          const openAnns = await db
            .select()
            .from(schema.annotations)
            .where(eq(schema.annotations.runId, runId));
          const staleList = openAnns.filter((a) => annotationStaleHandled(a));
          const openList = openAnns.filter(
            (a) => a.status === "open" && annotationBlocking(a),
          );
          if (staleList.length > 0) {
            throw new Error(
              `完成被拒：本执行单还有 ${staleList.length} 条批注的处理已过期（针对旧版本要求）：${staleList.map((a) => `#${a.id}（当前要求 v${a.reqVersion}，已处理 v${a.handledReqVersion}）`).join("；")}。要求已改版，旧版本的回应/确认不算数，请按当前版本重新处理`,
            );
          }
          if (openList.length > 0) {
            throw new Error(
              `完成被拒：本执行单还有 ${openList.length} 条未处理批注（blocking）：${openList.map((a) => `#${a.id}「${(a.text || a.prompt).slice(0, 30)}」（要求 v${a.reqVersion}）`).join("；")}。请先追加批次回应这些批注（responds_to），或由批注人确认后再完成`,
            );
          }
          if(renderedRelations&&!finalBatch?.full_timeline)throw Error("完成被拒：编导关系回执必须与冻结全片批次一起提交");
          await requireRunAcceptance(ctx,row,finalBatch,checkResults,outputs);
          const board=await prepareStoryboard(ctx,row,outputs,true);
          const review = finalBatch ? `${finalBatch.id} · ${finalBatch.reviewed_at ? "用户已验收" : "用户未验收"}` : "无交付批次";
          completed = { summary, outputsCount: outputs.length, pass, count: checkResults.length, review };
          db.transaction(tx => {
            const current = tx.select().from(schema.runs).where(eq(schema.runs.id, runId)).get();
            if (!current || current.status !== "running" || current.batchesJson !== row.batchesJson
              || current.taskPackJson !== row.taskPackJson || current.stepsJson !== row.stepsJson) {
              throw new Error("执行单或批次已变，请刷新后重新结单");
            }
            const notes = tx.select().from(schema.annotations).where(eq(schema.annotations.runId, runId)).all();
            if (notes.some(note => annotationStaleHandled(note) || (note.status === "open" && annotationBlocking(note)))) {
              throw new Error("结单期间出现待处理批注，请先复核");
            }
            insertStoryboard(tx,row.projectId,board);
            tx.update(schema.runs).set({
              status: "done",
              summary,
              outputsJson: JSON.stringify(outputs),
              checkResultsJson: JSON.stringify(checkResults),
              finishedAt: new Date(),
              updatedAt: new Date(),
            }).where(eq(schema.runs.id, runId)).run();
          });
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => {
          const { summary, outputsCount, pass, count, review } = completed;
          return {
            targetLabel: runTitle,
            detail: `状态：执行中 → 已完成；产物 ${outputsCount} 项；检查 ${count} 项（通过 ${pass} / 未通过 ${count - pass}）；${review}；摘要：${truncVal(summary)}`,
          };
        },
      );
    },
  }),

  failRun: defineAction({
    description:
      "把一张执行中的执行单标记为失败：失败原因必填，自动记录结束时间。只能从「执行中」推进。",
    request: z.object({
      id: z.number().int().positive(),
      failure_reason: z.string(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let runTitle = "";
      return audited(
        ctx,
        {
          module: "run",
          action: "标记执行单失败",
          targetType: "run",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          if (!args.failure_reason.trim()) {
            throw new Error("标记失败必须填写失败原因 failureReason");
          }
          const row = await getRunRow(ctx, args.id);
          runTitle = row.title;
          if (row.status !== "running") {
            throw new Error(
              `执行单当前状态是「${row.status}」，只有执行中的执行单可以标记失败`,
            );
          }
          const db = ctx.db<typeof schema>();
          await db
            .update(schema.runs)
            .set({
              status: "failed",
              failureReason: args.failure_reason.trim(),
              finishedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(schema.runs.id, args.id));
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({
          targetLabel: runTitle,
          detail: `状态：执行中 → 失败；失败原因：${truncVal(args.failure_reason.trim())}`,
        }),
      );
    },
  }),

  handoffRun: defineAction({
    description: "把已领取或执行中的任务交给新执行者。需要当前领取记录与理由；若旧执行进程已经停止，可明确暂停活动目标并保留现场。",
    request: z.object({
      run_id: z.number().int().positive(), expected_claimed_by: z.string().min(1),
      expected_claimed_at: z.iso.datetime(), claimed_by: z.string().trim().min(1).max(120),
      reason: z.string().trim().min(1).max(500), interrupt_running: z.boolean().default(false),
    }),
    response: z.object({ claimed_by: z.string(), claimed_at: z.iso.datetime() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "run", action: "移交执行单", targetType: "run", targetId: args.run_id }, async () => {
        const run = await getRunRow(ctx, args.run_id);
        if (run.status !== "claimed" && run.status !== "running") throw new Error("只能移交在制执行单");
        if (run.claimedBy !== args.expected_claimed_by || run.claimedAt?.toISOString() !== args.expected_claimed_at)
          throw new Error("领取记录已变化，请刷新后再移交");
        if (run.claimedBy === args.claimed_by) throw new Error("请填写不同的新执行者");
        const db = ctx.db<typeof schema>();
        const activeChanges = await db.select({ id: schema.changeRequests.id }).from(schema.changeRequests)
          .where(and(eq(schema.changeRequests.runId, run.id), eq(schema.changeRequests.status, "planned")));
        if (activeChanges.length) throw new Error("受控修改尚未回报结果，请先处理再移交");
        const steps = parseRunSteps(run.stepsJson);
        const active = steps.find(step => step.status === "running");
        if (active && !args.interrupt_running) throw new Error("还有小目标在执行；请先暂停，或确认旧进程已停止后接管");
        const now = new Date(Math.max(Date.now(), Date.parse(args.expected_claimed_at) + 1));
        if (active) {
          active.status = "waiting";
          active.note = `接管暂停 · ${args.reason}`;
          active.updated_at = now.toISOString();
          active.updates.push({ at: active.updated_at, status: "waiting", tool: active.tool, note: active.note, evidence: active.evidence });
          if (active.updates.length > 500) { active.updates.shift(); active.omitted_updates++; }
        }
        await db.update(schema.runs).set({
          claimedBy: args.claimed_by, claimedAt: now, updatedAt: now,
          ...(active ? {stepsJson: JSON.stringify(runStepsSchema.parse(steps))} : {}),
        }).where(eq(schema.runs.id, run.id));
        ctx.invalidateQueries(runProgressQueries);
        return { claimed_by: args.claimed_by, claimed_at: now.toISOString() };
      }, () => ({ detail: `${args.expected_claimed_by} → ${args.claimed_by}；${args.reason}` }));
    },
  }),

  deleteRun: defineAction({
    description: "删除一张执行单（关联它的评价会解除关联、保留评价本身）。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      return audited(
        ctx,
        {
          module: "run",
          action: "删除执行单",
          targetType: "run",
          targetId: args.id,
          detail: "关联评价解除关联、保留评价本身",
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.runs)
            .where(eq(schema.runs.id, args.id))
            .limit(1);
          label = old?.title ?? "";
          await db.batch([
            db
              .update(schema.reviews)
              .set({ runId: null })
              .where(eq(schema.reviews.runId, args.id)),
            db
              .delete(schema.annotations)
              .where(eq(schema.annotations.runId, args.id)),
            db.delete(schema.runs).where(eq(schema.runs.id, args.id)),
          ]);
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label }),
      );
    },
  }),
} satisfies ActionsModule;
