import { readDesignLatest } from "../../design-space";
import { freezeRenderRelations } from "../lib/render-relations";
import { summarizeStoryEventTrack, storyEventSummarySchema } from "../../../../shared/story-event-track";
import { resolveSelectedStyle, selectedStyleSchema } from "../lib/style-tree";
import { compactCreativeReference } from "../../../../shared/creative-reference-brief.mjs";
import { deliverySummary, frozenDelivery } from "../../../../shared/production-handoff";
import { readDeliveredRefs, recommend } from "../lib/resource-push";
import { routeBriefSchema } from "../../../../shared/route-decision";
import { probeLocalReadiness } from "../../../../runtime/readiness-probe";
import { adviseRoute } from "../../route-advisor";
import { resourcePushSchema } from "../../../../shared/execution";
import { frozenPath, pathSummarySchema } from "../../../../shared/creative-path-work-order";
import { creativeRequirements, creativeIntent, adoptedIntent, explicitRequirements } from "../../../../shared/project-imagination";
import { capabilityAcceptanceProgress } from "../lib/capability-evidence";
import { capabilityStepViewSchema } from "../../../../shared/capability-match";
import { stepCapabilityContext } from "../lib/capability-match";
import { directorReferenceSchema, parsedDirectorReference } from "../../../../shared/director-reference";
import { annotationPaperSchema, parsedAnnotationPaper } from "../../../../shared/annotation-paper";
import { masterReview } from "../../../../shared/master-review.mjs";
import { masterReviewSchema } from "../../../../shared/master-review-schema";
import {readProjectSemantic} from "../lib/semantic-categories";
import {semanticSnapshotSchema,semanticForStage} from "../../../../shared/semantic-categories";
import { runStage } from "../../../../runtime/local-assist.mjs";
import { stageSummary } from "../../../../shared/stage-summary.mjs";
import { styleSummarySchema, stageStyleSnapshotSchema, styleStageSchema, stageStyleRuleSchema } from "../../../../shared/stage-style";
import { isLateReview } from "../../../../shared/run-closeout";
import { performanceBoundaries } from "../lib/performance-review";
import { frozenResourceWorkflowSummary } from "../../../../shared/scene-resources";
// 由 server/src/actions.ts 原样迁出（拆分第 5 组，2026-11-22），逻辑未改。
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { defineAction, z } from "../../../../runtime/actions";
import { annotationDesignResourcesSchema } from "../../../../shared/annotation-resources";
import { poolKindSchema, stepPools } from "../../../../shared/design-pools";
import { sketchSubmissionSchema } from "../../../../shared/design-sketch";
import { RECENT_RUN_PICKER_LIMIT, decisionSchema, effectiveStepStatus, goalSummary, parseRunSteps, runWorkflow, stepProgressSchema, stepStatusSchema, workflowSchema } from "../../../../shared/execution";
import { motionHandoff, motionHandoffSchema, motionStepKeySchema } from "../../../../shared/motion-handoff";
import * as schema from "../../schema";
import { packFingerprint, stableStringify,semanticFingerprint } from "../lib/hash";
import { asRecord } from "../lib/parse";
import { parseFormats } from "../lib/scene";
import { workflowDelivery, annotationBlocking, annotationStaleHandled, getRunRow, parsedAnchor, parsedAudioAnchor, parsedAnnotationResources, parseRunBatches, runOut, runOutputSchema, runOutSchema, runPurpose, type RunRow } from "../lib/run";
import { buildPackObject, sceneWithFeedback } from "../lib/task-pack";

import { isSketchRun } from "./shared";

export const queryRunActions = {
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
          // Rebuild the same render contracts as createRun. A stale graph
          // cannot establish equivalence and falls through to "unknown".
          if (pack.scenes.length) {
            const {state} = await readDesignLatest(ctx, pid);
            if (state.script_relation_graph) {
              pack.render_relations = freezeRenderRelations(state.script_relation_graph,
                asRecord(pack.project)?.version, pack.fps, pack.scenes);
            }
          }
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

  getRunBrief: defineAction({
    readOnly: true,
    description: "只返回接手执行单所需的当前目标、谁来推进、最新批次、决定摘要与批注要求版本。指定 scene_id 时按需读取该场的冻结规划。不会推进批注游标。",
    request: z.object({ run_id: z.number().int().positive(), scene_id: z.string().min(1).max(160).optional(), contact_goal: motionStepKeySchema.optional(), auto_guidance:z.boolean().optional(), include_push_history:z.literal(true).optional() }),
    response: z.object({
      run_id: z.number(), project_id: z.number(), title: z.string(), goal: z.string(), film_type: z.string().optional(), semantic:semanticSnapshotSchema.optional(), workflow: workflowSchema,
      push_history:z.array(resourcePushSchema.element.extend({step_title:z.string().optional()})).optional(),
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
      route_brief: routeBriefSchema.optional(),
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
      const currentProject=db.select({raw:schema.projects.imaginationJson,goal:schema.projects.goal,name:schema.projects.name,fps:schema.projects.fps,formats:schema.projects.formatsJson,filmType:schema.projects.filmType,semanticCategoryId:schema.projects.semanticCategoryId}).from(schema.projects)
        .where(eq(schema.projects.id,run.projectId)).get();
      const intentChanged=!!currentProject && (
        stableStringify(frozenIntent)!==stableStringify(adoptedIntent(currentProject.raw)) ||
        stableStringify(requirements)!==stableStringify(explicitRequirements(currentProject.raw)));
      const currentVersion=db.select({version:schema.projectVersions.versionNo}).from(schema.projectVersions)
        .where(eq(schema.projectVersions.projectId,run.projectId)).orderBy(desc(schema.projectVersions.versionNo)).limit(1).get()?.version;
      const frozenProject=asRecord(pack?.project);
      const scriptChanged=typeof frozenProject?.version==="number" && currentVersion!==frozenProject.version;
      const settingsChanged=!!currentProject && !!pack && (currentProject.goal!==frozenProject?.goal ||
        currentProject.name!==pack.title || currentProject.fps!==pack.fps ||
        stableStringify(parseFormats(currentProject.formats))!==stableStringify(pack.formats));
      const semanticChanged=!!currentProject&&semanticFingerprint(pack?.semantic)!==semanticFingerprint(readProjectSemantic(ctx,currentProject));
      let renderNotice = "";
      let pendingReview = false;
      if (currentProject && !pack?.voice_version_id && pack?.purpose!=="sketch" && sceneRows.length) {
        try {
          const {state} = await readDesignLatest(ctx, run.projectId);
          const graph = state.script_relation_graph;
          const live = graph && freezeRenderRelations(graph,currentVersion,currentProject.fps,sceneRows);
          if (stableStringify(live)!==stableStringify(pack?.render_relations))
            renderNotice = "镜头渲染关系已变化。旧单沿用冻结关系，采用新关系请重新建单。";
        } catch {
          renderNotice = "当前渲染关系无法核对，请检查编导图谱的文稿版本和镜头帧段。";
        }
        const r = schema.reviews;
        pendingReview = !!db.select({id:r.id}).from(r).innerJoin(s,eq(s.id,r.nextSceneId))
          .where(and(eq(r.projectId,run.projectId),eq(s.projectId,run.projectId))).limit(1).get();
      }
      const changed=!pack?.voice_version_id && pack?.purpose!=="sketch" && (scriptChanged || settingsChanged || intentChanged || semanticChanged || !!renderNotice || currentScenes!==frozen.length ||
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
          semanticChanged?"项目语义指导已变化。旧单保留冻结提示，采用新指导请重新建单。":
          renderNotice ? renderNotice :
          changed && frozen.length?"项目分镜已变化。旧单仍用冻结场景，按新规划制作需重新建单。":
          pendingReview ? "有新审片反馈等待下一张制作单领取。当前单仍按原批注执行。" :
          frozen.length?"用 context --run "+run.id+" --scene <场景ID> 读该镜意图与指南，--full 查看文案挂载。":
          currentScenes?"原执行单没有冻结场景，当前规划已补录。用 listScenes 查看，后续制作请重新建单。":
          skip?"按已登记的跳过理由执行。若已有分镜，请在交付时附 shots.md。":
          "旧执行单没有场景或跳过理由。已有分镜文件时用 importRunStoryboard 补录。",
      };
      const goal = asRecord(pack?.project)?.goal;
      const frozenFilmType = asRecord(pack?.project)?.film_type;
      const filmType = typeof frozenFilmType === "string" && frozenFilmType ? frozenFilmType
        : typeof currentProject?.filmType === "string" && currentProject.filmType ? currentProject.filmType : "";
      const selectedStyle = selectedStyleSchema.safeParse(pack?.selected_style).data
        ?? resolveSelectedStyle(ctx,(asRecord(asRecord(pack?.diffusion)?.fields)?.style as {ref?:string}|undefined)?.ref);
      const resourceWorkflow = frozenResourceWorkflowSummary.safeParse(pack?.resource_workflow).data;
      const contactGoal = args.contact_goal ? leaves.find(step => step.key === args.contact_goal && step.motion_step_key)
        : [active, ...leaves].find(step => step?.motion_step_key && effectiveStepStatus(step, steps) !== "completed");
      if (args.contact_goal && !contactGoal) throw new Error("该目标未绑定动作触地帧");
      const contact_handoff = contactGoal && motionHandoff(contactGoal, steps);
      const sketch_requests = leaves.flatMap(step => step.sketch_request ? [{...step.sketch_request,key:step.key,status:step.status}] : []);
      const actualStage=runStage({workflow,progress:{current:active,next},annotations:unresolved,latest_batch:batch});
      const inferred_stage=args.auto_guidance ? actualStage : undefined;
      const semantic=semanticForStage(semanticSnapshotSchema.safeParse(pack?.semantic).data,actualStage);
      const phase=styleStageSchema.safeParse(inferred_stage).data;
      const rules=phase && stageStyleSnapshotSchema.safeParse(pack?.stage_style).data?.[phase];
      const trials=steps.flatMap(step=>{
        const p=step.technical_plan?.probe,scene_id=step.capability_plan?.scene_id;
        if(!p?.review_required||!scene_id)return [];
        const state=step.technical_probes?.at(-1)?.review?.result;
        return [{key:step.key,scene_id,question:p.question,start_frame:p.start_frame,end_frame:p.end_frame,
          status:state==="pass"?"passed" as const:state==="fail"?"failed" as const:"pending" as const}];
      }).sort((a,b)=>Number(a.status==="passed")-Number(b.status==="passed"));
      const history = () => {
        const items = steps.flatMap(step => (step.resource_push ?? []).map(item => ({...item, step_title:step.title})));
        const known = new Set(items.map(item => item.ref));
        const missing = [...readDeliveredRefs(ctx,run.id,run.stepsJson)].filter(ref => !known.has(ref));
        // Legacy receipts only contain references. Never infer historical reasons or feedback.
        const slugs = missing.filter(ref => /^(skill|capability):/.test(ref)).map(ref => ref.split(":")[1]!);
        const c = schema.capabilities;
        const names = new Map(slugs.length ? db.select({slug:c.slug,name:c.name}).from(c)
          .where(inArray(c.slug,slugs)).all().map(row => [row.slug,row.name] as const) : []);
        return [...items,...missing.map(ref => ({
          ref, title:/^(skill|capability):/.test(ref) ? names.get(ref.split(":")[1]!) ?? ref : ref,
          reason:"", state:"unreported" as const,
        }))];
      };
      return { ...(args.include_push_history && {push_history:history()}), ...(trials.length&&{risk_trials:{pending:trials.filter(t=>t.status!=="passed").length,items:trials.slice(0,8)}}), ...(args.auto_guidance && {resource_push:active?.resource_push ?? recommend(ctx,run.projectId,run.taskPackJson,active ?? next)}), ...(inferred_stage && {inferred_stage}), ...(phase && rules?.length && {stage_style:{stage:phase,rules}}),
        run_id: run.id, project_id: run.projectId, title: run.title, goal: typeof goal === "string" ? goal.slice(0, 220) : "",
        ...(filmType && { film_type: filmType }),
        ...(semantic&&{semantic}),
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
        route_brief: adviseRoute({
          goal: typeof goal === "string" ? goal : run.title,
          creative_intent: frozenIntent?.intent,
          readiness: probeLocalReadiness(ctx.paths),
        }),
      };
    },
  }),
};
