import { readChain, readDiffusion } from "../../../../shared/creative-chain";
import { boardSchema } from "../../../../shared/collaboration";
import { readImagination } from "../../../../shared/project-imagination";
import { parsedDirectorReference } from "../../../../shared/director-reference";
import { parsedAnnotationPaper } from "../../../../shared/annotation-paper";
import { customTransitionsSchema, transitionRegistryKey, transitionStatsKey, transitionStatsSchema } from "../../../../shared/script-transitions";
// 由 server/src/actions.ts 原样迁出（拆分第 8 组，2026-11-22），逻辑未改。
import { asc, eq } from "drizzle-orm";
import { defineAction, z } from "../../../../runtime/actions";
import { parseRunSteps } from "../../../../shared/execution";
import {readSemanticRegistry} from "../lib/semantic-categories";
import { parsePreferences } from "../../../../shared/preferences";
import * as schema from "../../schema";
import { exportRecordTables } from "../lib/backup-tables";
import { audited } from "../lib/audit";
import { parseCapabilityContracts, parseInterfaces } from "../lib/capability";
import { readLibraryFavorites } from "../library-favorites";
import { colorSchemeOut } from "../lib/color";
import { recipeRowHash } from "../lib/hash";
import { parseShots, parseStringArray } from "../lib/parse";
import { parseGuideIds } from "../lib/project";
import { commentOut, parsedAnchor, parsedAudioAnchor, parsedAnnotationResources, parseRunBatches, parseRunCheckResults, parseRunOutputs, storedRunBatch } from "../lib/run";
import { parseCarry, parseCues, parseFormats, parseLayers, parseMarks, parseMomentSnapshot } from "../lib/scene";
import { parseSceneTransitions } from "../lib/scene-transitions";
import { parseRecipeJson } from "./shared";

export const exportDataActions = {
  exportAll: defineAction({
    description:
      "导出全部数据（项目、版本、场景、能力、评价、经验、执行单 runs、协同批注 annotations、时刻验证收据、三维配方、配色方案 colorSchemes、对比）为一份 JSON；执行单带 id、任务包快照与分批交付 batches，批注带 id（批次 respondsTo 按 id 引用），评价带 run_id 与时刻解析快照，对比带 scene_ids 场景关联（导入保留场景 id），配色方案带 id、色板内容和指定状态，导入后状态与关联不丢。可选 include_logs（默认开）：备份同时带操作日志，导入时按时间合并追加、不覆盖既有日志。",
    request: z.object({ include_logs: z.boolean().default(true) }),
    response: z.object({ json: z.string() }),
    async handler(ctx, args) {
      let exportDetail = "";
      return audited(
        ctx,
        { module: "data", action: "导出全量备份", targetType: "data" },
        async () => {
      const db = ctx.db<typeof schema>();
      const [
        projects,
        versions,
        sceneRows,
        caps,
        reviewRows,
        lessonRows,
        runRows,
        receiptRows,
        recipeRows,
        comparisonRows,
        comparisonLinkRows,
        annotationRows,
        colorSchemeRows,
        annotationCommentRows,
        preferenceRows,
        lciRows,
        designRows,
        textNoteRows,
        transitionRegistryRows,
        transitionStatsRows,
      ] = await Promise.all([
        db.select().from(schema.projects),
        db.select().from(schema.projectVersions),
        db.select().from(schema.scenes),
        db.select().from(schema.capabilities),
        db.select().from(schema.reviews),
        db.select().from(schema.lessons),
        db.select().from(schema.runs),
        db.select().from(schema.executionReceipts),
        db.select().from(schema.recipes3d),
        db.select().from(schema.comparisons),
        db.select().from(schema.comparisonScenes),
        db.select().from(schema.annotations),
        db.select().from(schema.colorSchemes),
        db.select().from(schema.annotationComments),
        db.select().from(schema.settings).where(eq(schema.settings.key, "app_preferences")),
        db.select().from(schema.lciEvents).orderBy(asc(schema.lciEvents.at), asc(schema.lciEvents.id)),
        db.select().from(schema.designRevisions).orderBy(asc(schema.designRevisions.projectId), asc(schema.designRevisions.revision)),
        db.select().from(schema.textReviewNotes).orderBy(asc(schema.textReviewNotes.id)),
        db.select().from(schema.settings).where(eq(schema.settings.key, transitionRegistryKey)),
        db.select().from(schema.settings).where(eq(schema.settings.key, transitionStatsKey)),
      ]);
      // 以记录 JSON 存放的表按 lib/backup-tables.ts 的登记统一导出
      const recordTables = await exportRecordTables(db);
      const favorites = await readLibraryFavorites(ctx);
      const favoriteCapabilityIds = new Set(favorites.capability_ids);
      const pathGroups=await db.select().from(schema.creativePathGroups);
      const semanticRegistry=readSemanticRegistry(ctx);
      const data = {
        ...(semanticRegistry.revision&&{semanticRegistry}),
        ...(pathGroups.length&&{creativePathGroups:pathGroups.map(row=>({id:row.id,name:row.name,board:JSON.parse(row.boardJson),...(row.outputsJson!=="[]"&&{outputs:JSON.parse(row.outputsJson)})}))}),
        format: "creative-harness/export@1",
        exported_at: new Date().toISOString(),
        pickerStats: favorites.picker_stats,
        libraryFavorites: { resource_ids: favorites.resource_ids,
          capability_slugs: caps.filter(cap => favoriteCapabilityIds.has(cap.id)).map(cap => cap.slug) },
        appPreferences: parsePreferences(preferenceRows[0]?.value),
        lciEvents: lciRows.map(row => JSON.parse(row.payloadJson)),
        designRevisions: designRows.map(row => ({ project_id: row.projectId, revision: row.revision, at: row.at, event: JSON.parse(row.eventJson), state: JSON.parse(row.stateJson) })),
        ...(transitionRegistryRows[0] ? { scriptTransitionResources: customTransitionsSchema.parse(JSON.parse(transitionRegistryRows[0].value)) } : {}),
        ...(transitionStatsRows[0] ? { scriptTransitionStats: transitionStatsSchema.parse(JSON.parse(transitionStatsRows[0].value)) } : {}),
        textNotes: textNoteRows.map(row => ({ id: row.id, project_id: row.projectId, state: JSON.parse(row.stateJson) })),
        ...recordTables,
        projects: projects.map((p) => ({
          id: p.id,
          name: p.name,
          goal: p.goal,
          fps: p.fps,
          formats: parseFormats(p.formatsJson),
          design_system_id: p.designSystemId,
          ...(p.projectMode === "reverse" && {project_mode:"reverse"}),
          ...(p.stageStyleJson && {stage_style:JSON.parse(p.stageStyleJson)}),
          ...(p.creativePathGroupId!==null&&{creative_path_group_id:p.creativePathGroupId}),
          ...(p.collaborationJson && {collaboration:boardSchema.parse(JSON.parse(p.collaborationJson))}),
          ...(p.imaginationJson && {imagination:readImagination(p.imaginationJson)}),
          ...(p.diffusionJson&&{diffusion:readDiffusion(p.diffusionJson)}),
          ...(p.creativePathJson && {creative_path:JSON.parse(p.creativePathJson),creative_path_started:p.creativePathStarted}),
          film_type: p.filmType,
          ...(p.semanticCategoryId&&{semantic_category_id:p.semanticCategoryId}),
          ...(p.scriptStyle ? { script_style: p.scriptStyle } : {}),
          created_at: p.createdAt.toISOString(),
          updated_at: p.updatedAt.toISOString(),
        })),
        versions: versions.map((v) => ({
          id: v.id,
          project_id: v.projectId,
          version_no: v.versionNo,
          script: v.script,
          change_reason: v.changeReason,
          source_version_no: v.sourceVersionNo,
          created_at: v.createdAt.toISOString(),
        })),
        scenes: sceneRows.map((s) => {
          const transitions = parseSceneTransitions(s.carryJson);
          return {
          id: s.id,
          project_id: s.projectId,
          title: s.title,
          slug: s.slug,
          dur_frames: s.durFrames,
          intent: s.intent,
          style: s.style,
          camera: s.camera,
          motion: s.motion,
          material: s.material,
          sound: s.sound,
          keep: s.keep,
          avoid: s.avoid,
          layers: parseLayers(s.layersJson),
          marks: parseMarks(s.marksJson),
          cues: parseCues(s.cuesJson),
          guide_ids: parseGuideIds(s.guidesJson),
          carry: parseCarry(s.carryJson),
          director_reference: parsedDirectorReference(s.directorReferenceJson),
          director_note: s.directorNote || undefined,
          director_sound_resources: s.directorSoundResourcesJson!=="[]" ? parsedAnnotationResources(s.directorSoundResourcesJson) : undefined,
          ...(transitions.length ? { scene_transitions: transitions } : {}),
          sort_order: s.sortOrder,
          };
        }),
        capabilities: caps.map((c) => ({
          slug: c.slug,
          name: c.name,
          description: c.description,
          version: c.version,
          repo_url: c.repoUrl,
          license: c.license,
          attribution: c.attribution,
          kind: c.kind,
          interfaces: parseInterfaces(c.interfacesJson),
          inputs: c.inputs,
          outputs: c.outputs,
          checks: parseStringArray(c.checksJson),
          triggers: parseStringArray(c.triggersJson),
          contracts: parseCapabilityContracts(c.contractsJson),
          status: c.status,
          notes: c.notes,
        })),
        runs: runRows.map((r) => ({
          id: r.id,
          project_id: r.projectId,
          title: r.title,
          task_pack_json: r.taskPackJson,
          status: r.status,
          claimed_by: r.claimedBy,
          claimed_at: r.claimedAt ? r.claimedAt.toISOString() : null,
          started_at: r.startedAt ? r.startedAt.toISOString() : null,
          finished_at: r.finishedAt ? r.finishedAt.toISOString() : null,
          summary: r.summary,
          outputs: parseRunOutputs(r.outputsJson),
          check_results: parseRunCheckResults(r.checkResultsJson),
          // 分批交付批次：随执行单走（batch 内 respondsTo 为批注 id，批注段同批导出、id 保留）
          batches: parseRunBatches(r.batchesJson).map(storedRunBatch),
          steps: parseRunSteps(r.stepsJson),
          ...(r.chainJson&&{chain:readChain(r.chainJson)}),
          failure_reason: r.failureReason,
          created_at: r.createdAt.toISOString(),
          updated_at: r.updatedAt.toISOString(),
        })),
        // 协同批注：保留 id（批次 respondsTo 按 id 引用）；导入时 run_id 悬空整条跳过并计数
        annotations: annotationRows.map((a) => ({
          id: a.id,
          project_id: a.projectId,
          run_id: a.runId,
          batch_id: a.batchId ?? null,
          output_label: a.outputLabel,
          anchor: parsedAnchor(a.anchorJson),
          ...(parsedAudioAnchor(a.anchorJson) ? {audio_anchor:parsedAudioAnchor(a.anchorJson)} : {}),
          address: a.address,
          kind: a.kind,
          text: a.text,
          prompt: a.prompt,
          skill_id: a.skillId,
          design_resources: parsedAnnotationResources(a.designResourcesJson),
          design_paper: parsedAnnotationPaper(a.designPaperJson),
          director_reference: parsedDirectorReference(a.directorReferenceJson),
          origin: a.origin,
          source_mark: a.sourceMark,
          status: a.status,
          req_version: a.reqVersion,
          handled_req_version: a.handledReqVersion,
          created_at: a.createdAt.toISOString(),
          addressed_at: a.addressedAt ? a.addressedAt.toISOString() : null,
          resolved_at: a.resolvedAt ? a.resolvedAt.toISOString() : null,
        })),
        annotationComments: annotationCommentRows.map(commentOut),
        receipts: receiptRows.map((r) => ({
          project_id: r.projectId,
          moment: r.moment,
          executed_by: r.executedBy,
          note: r.note,
          verified: r.verified,
          recipe_id: r.recipeId ?? null,
          outputs: parseRunOutputs(r.outputsJson),
          tool_chain: r.toolChain,
          executor_text: r.executorText,
          drift: r.evidenceDrift === 1,
          created_at: r.createdAt.toISOString(),
        })),
        recipes3d: recipeRows.map((r) => ({
          id: r.id,
          project_id: r.projectId,
          title: r.title,
          recipe: parseRecipeJson(r.recipeJson),
          content_hash: recipeRowHash(r),
          created_at: r.createdAt.toISOString(),
          updated_at: r.updatedAt.toISOString(),
        })),
        colorSchemes: colorSchemeRows.map((r) => {
          const o = colorSchemeOut(r);
          return {
            id: o.id,
            project_id: o.project_id,
            seed: o.seed,
            variant: o.variant,
            light: o.light,
            dark: o.dark,
            ...(o.palette ? { palette: o.palette } : {}),
            ...(o.selected ? { selected: true } : {}),
            created_at: o.created_at,
          };
        }),
        reviews: reviewRows.map((r) => ({
          project_id: r.projectId,
          run_id: r.runId ?? null,
          scene_label: r.sceneLabel,
          next_scene_id: r.nextSceneId,
          moment: r.moment,
          moment_resolved: parseMomentSnapshot(r.momentResolved),
          criterion: r.criterion,
          shots: parseShots(r.shotsJson),
          score_visual: r.scoreVisual,
          score_expression: r.scoreExpression,
          score_engineering: r.scoreEngineering,
          problem: r.problem,
          change_needed: r.changeNeeded,
          keep: r.keep,
          created_at: r.createdAt.toISOString(),
        })),
        // 对比：场景引用按 scene_ids 写出（导入保留场景 id，关联不丢；顺序即列序，可重复）
        comparisons: comparisonRows.map((c) => ({
          id: c.id,
          name: c.name,
          criterion: c.criterion,
          created_at: c.createdAt.toISOString(),
          scene_ids: comparisonLinkRows
            .filter((l) => l.comparisonId === c.id)
            .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
            .map((l) => l.sceneId),
        })),
        lessons: lessonRows.map((l) => ({
          id:l.id,
          ...(l.styleStage && {style_stage:l.styleStage}),
          ...(l.reverseCaseId && {reverse_case_id:l.reverseCaseId}),
          rule: l.rule,
          why: l.why,
          check_text: l.checkText,
          triggers: parseStringArray(l.triggersJson),
          status: l.status,
          fail_reason: l.failReason,
          source_project: l.sourceProject,
          created_at: l.createdAt.toISOString(),
          updated_at: l.updatedAt.toISOString(),
        })),
        // 可选含日志（默认开）：导入时按时间合并追加、不覆盖既有日志
        ...(args.include_logs
          ? {
              logs: (
                await db
                  .select()
                  .from(schema.opLogs)
                  .orderBy(asc(schema.opLogs.id))
              ).map((l) => ({
                module: l.module,
                action: l.action,
                target_type: l.targetType,
                target_id: l.targetId,
                target_label: l.targetLabel,
                result: l.result,
                detail: l.detail,
                created_at: l.createdAt.toISOString(),
              })),
            }
          : {}),
      };
      const logCount = args.include_logs
        ? await db
            .select({ id: schema.opLogs.id })
            .from(schema.opLogs)
            .then((rows) => rows.length)
        : 0;
      exportDetail = `备份计数：项目 ${projects.length}、版本 ${versions.length}、场景 ${sceneRows.length}、能力 ${caps.length}、执行单 ${runRows.length}、批注 ${annotationRows.length}、收据 ${receiptRows.length}、评价 ${reviewRows.length}、经验 ${lessonRows.length}、三维配方 ${recipeRows.length}、配色方案 ${colorSchemeRows.length}、对比 ${comparisonRows.length}${args.include_logs ? `、日志 ${logCount} 条` : "（不含日志）"}`;
      return { json: JSON.stringify(data, null, 2) };
        },
        () => ({ detail: exportDetail }),
      ).then(({ json }) => ({ json }));
    },
  }),
};
