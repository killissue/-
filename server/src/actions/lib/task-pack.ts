import {readProjectSemantic} from "./semantic-categories";
import { getFilmTypeFocusBundle } from "../../../../shared/film-type-stage-hints.mjs";
import { freezeStoryEventTrack } from "../../../../shared/story-event-track";
import {readDiffusion} from "../../../../shared/creative-chain";
import { resolveSelectedStyle } from "./style-tree";
import {prepareDelivery} from "./delivery";
import type {ProductionHandoff} from "../../../../shared/production-handoff";
import { readPathKickoff } from "../creative-path-brief";
import { pathSummary } from "../../../../shared/creative-path-work-order";
import { adoptedIntent, directionText, explicitRequirements } from "../../../../shared/project-imagination";
import { parsedAnnotationResources } from "./run";
import { parsedDirectorReference } from "../../../../shared/director-reference";
import { directionFor, splitIntent } from "./visual-intent";
import { masterPolicy } from "../../../../shared/master-review.mjs";
import { readProjectStageStyle, readStageSelection } from "./stage-style";
import { readPerformanceHandoff } from "../../../../shared/performance-handoff";
import { locateTextAnchor, normalizeScript, textNoteStateSchema } from "../../../../shared/text-review";
import { processingOrder } from "../../../../shared/processing-priority";
import basicElementMotion from "../../../../shared/basic-element-motion-default.json";
import { builtInUnitRef, isBuiltInUnitKind } from "../../../../shared/skill-kind";
// 由 server/src/actions.ts 原样迁出（拆分第 5 组，2026-11-22），逻辑未改。
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import { type Ctx } from "../../../../runtime/actions";
import { findScriptStyle } from "../../../../shared/script-styles";
import { readDesignContracts, readDesignLatest } from "../../design-space";
import { freezePerformancePlan } from "../../../../shared/performance-assets";
import { findDesignSystem } from "../../design-systems";
import { findGuide } from "../../guides";
import * as schema from "../../schema";
import { availableDesignResources } from "../design-library";
import { parseAssetRef } from "../../../../shared/route-decision";
import { colorSchemeOut } from "./color";
import { isRetiredCatalogCapability, isWiredUnverified, parseInterfaces } from "./capability";
import { readProjectStack, resolveDesignStack, stackCorpus } from "./design-stack";
import { currentSceneResourceUnits, frozenSceneResources, isCurrentSceneResource, readResourceWorkflow, readSceneResourcePlans } from "./scene-resources";
import { asRecord, normalizeTriggers, parseStringArray } from "./parse";
import { parseGuideIds } from "./project";
import { checkContinuity } from "./continuity";
import { buildCreativeBrief } from "./creative-brief";
import { designSystemsDir, loadDesignUnits } from "./design-unit-lookup";
import { buildResolveScenes, resolveMomentAddress, carryIsEmpty, computeSceneEvents, ensureSceneSlugs, normAnim, parseCarry, parseCues, parseFormats, parseLayers, parseMarks, sceneAddresses } from "./scene";
import { parseSceneTransitions } from "./scene-transitions";

/** 本项目时刻验证收据汇总：总数、按场景（时刻地址首段）计数、最近一次执行时间与验证状态 */
export async function receiptsSummary(ctx: Ctx, projectId: number) {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.executionReceipts)
    .where(eq(schema.executionReceipts.projectId, projectId))
    .orderBy(desc(schema.executionReceipts.id));
  const byScene = new Map<
    string,
    { scene: string; count: number; latest_at: string; latest_verified: string }
  >();
  for (const r of rows) {
    const scene = r.moment.split(".")[0] || r.moment;
    const cur = byScene.get(scene);
    if (cur) {
      cur.count += 1;
    } else {
      byScene.set(scene, {
        scene,
        count: 1,
        latest_at: r.createdAt.toISOString(),
        latest_verified: r.verified,
      });
    }
  }
  const latest = rows[0];
  return {
    total: rows.length,
    by_scene: [...byScene.values()],
    latest_at: latest ? latest.createdAt.toISOString() : null,
    latest_verified: latest ? latest.verified : null,
  };
}

export type TaskPackObject = {
  production_handoff?:ProductionHandoff;
  review_feedback?: Array<{
    review_id: number; scene_id: string; moment: string; problem: string;
    change_needed: string; keep: string; verify: string;
  }>;
  title: string;
  scenes: unknown[];
  checks: string[];
  check_scope?: "run";
  designSystem?: {
    id: string;
    name: string;
    source: string;
    designMd: string;
    tokens: string;
  };
} & Record<string, unknown>;

/** Keep the short brief and the CLI's focused handoff consistent, even with more than three open notes. */
export function sceneWithFeedback(pack: Record<string, unknown> | null, plan: Record<string, unknown>) {
  const feedback = Array.isArray(pack?.review_feedback)
    ? pack.review_feedback.filter(item => asRecord(item)?.scene_id === plan.id) : [];
  return feedback.length ? { ...plan, review_feedback: feedback } : plan;
}

export type MatchedVerifiedLesson = {
  id: number;
  rule: string;
  why: string;
  check: string;
  matchedBy: string[];
};

export type MatchedFailedLesson = {
  id: number;
  rule: string;
  failureReason: string;
  matchedBy: string[];
};

/**
 * 匹配项目目标、场景意图、视听设计、保留项的正向分句、图层内容及声音 cue 标识。
 * 逐条经验查其 triggers 是否作为子串命中（英文不区分大小写）：
 * 已验证命中 → lessons；失败命中 → knownFailures（反模式警告）；候选不带入。
 */
export function ordinaryLessons(rows: (typeof schema.lessons.$inferSelect)[], stageJson: string) {
  const record=readStageSelection(stageJson);
  const phased=new Set(Object.values(record.version ? record.stages ?? {} : {}).flatMap(ids=>ids??[]));
  return rows.filter(row=>row.styleStage===null && (!phased.has(row.id)||row.status==="failed"));
}

export function matchLessonsForScenes(
  sceneRows: (typeof schema.scenes.$inferSelect)[],
  lessonRows: (typeof schema.lessons.$inferSelect)[],
  projectGoal = "",
): { lessons: MatchedVerifiedLesson[]; knownFailures: MatchedFailedLesson[] } {
  const corpus = [
    projectGoal,
    ...sceneRows.flatMap((s) => {
      const layers = parseLayers(s.layersJson);
      const cues = parseCues(s.cuesJson);
      return [
        s.intent,
        s.style,
        s.camera,
        s.motion,
        s.material,
        s.sound,
        s.keep,
        ...layers.map((l) => l.content),
        ...cues.flatMap((c) => [c.id, c.file]),
      ];
    }),
  ]
    .join("\n")
    .toLowerCase();
  const { positive } = splitIntent(corpus);
  const denied = splitIntent(projectGoal).negative;
  const lessons: MatchedVerifiedLesson[] = [];
  const knownFailures: MatchedFailedLesson[] = [];
  const sorted = [...lessonRows].sort((a, b) => a.id - b.id);
  for (const l of sorted) {
    if (l.status !== "verified" && l.status !== "failed") continue;
    const triggers = normalizeTriggers(parseStringArray(l.triggersJson));
    if (triggers.length === 0) continue;
    const matchedBy = triggers.filter((t) =>
      positive.includes(t.toLowerCase()) && !denied.includes(t.toLowerCase()),
    );
    if (matchedBy.length === 0) continue;
    if (l.status === "verified") {
      lessons.push({
        id: l.id,
        rule: l.rule,
        why: l.why,
        check: l.checkText,
        matchedBy,
      });
    } else {
      knownFailures.push({
        id: l.id,
        rule: l.rule,
        failureReason: l.failReason,
        matchedBy,
      });
    }
  }
  return { lessons, knownFailures };
}

function inferPackFocusStage(
  project: { projectMode: string },
  sceneCount: number,
  script: string,
) {
  if (project.projectMode === "reverse") return "reverse";
  if (!script.trim() && sceneCount === 0) return "script";
  if (sceneCount === 0) return "visual";
  return "production";
}

function filmTypeFocusField(filmType: string, stage: string) {
  if (!filmType) return undefined;
  const bundle = getFilmTypeFocusBundle(filmType, stage);
  if (!bundle.primary.length && !bundle.stage.length) return undefined;
  return {
    primary: [...bundle.primary],
    stage: [...bundle.stage],
    keys: [...bundle.keys],
  };
}

/** 组装任务包对象：计划（project/scenes/checks/designSystem）+ 已执行证据（receipts 汇总） */
export async function buildPackObject(
  ctx: Ctx,
  projectId: number,
): Promise<TaskPackObject> {
  const db = ctx.db<typeof schema>();
  const [p] = await db
    .select()
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId))
    .limit(1);
  if (!p) throw new Error("项目不存在，无法生成任务包");
  const versions = await db
    .select()
    .from(schema.projectVersions)
    .where(eq(schema.projectVersions.projectId, projectId))
    .orderBy(desc(schema.projectVersions.versionNo));
  const latest = versions[0];
  const script = normalizeScript(latest?.script ?? "");
  const scriptLayout = { references: [] as unknown[], transitions: [] as unknown[] };
  if (latest) {
    const rows = await db.select().from(schema.textReviewNotes).where(eq(schema.textReviewNotes.projectId, projectId))
      .orderBy(desc(schema.textReviewNotes.id));
    let catalog: ReturnType<typeof availableDesignResources> | undefined;
    for (const row of rows) {
      const note = textNoteStateSchema.parse(JSON.parse(row.stateJson));
      if (!note.transition && note.references) {
        const target = locateTextAnchor(note.anchor, script, latest.id);
        if (target.start !== null && target.end !== null) {
          const refs = note.references;
          if (refs.design_resources.length) catalog ??= availableDesignResources(ctx.paths.library, undefined, ctx.paths.data);
          const design_resources = refs.design_resources.filter(resource => catalog?.has(resource.id));
          const unavailable_design_resources = refs.design_resources.filter(resource => !catalog?.has(resource.id));
          scriptLayout.references.push({
            start: target.start, end: target.end, ...refs, design_resources,
            ...(unavailable_design_resources.length ? { unavailable_design_resources } : {}),
          });
        }
      }
    }
  }
  const sceneRows = await ensureSceneSlugs(ctx, projectId);
  const designState=(await readDesignLatest(ctx,projectId)).state;
  const performancePlan=designState.performance_plan;
  let storyEventTrack:ReturnType<typeof freezeStoryEventTrack>|undefined, storyEventWarning:string|undefined;
  if(designState.story_event_track)try{
    storyEventTrack=freezeStoryEventTrack(designState.story_event_track,latest?.versionNo,p.fps,sceneRows.map(s=>({id:s.slug,dur:s.durFrames})),designState.script_relation_graph);
  }catch(error){storyEventWarning=error instanceof Error?error.message:"剧情事件轨已过期";}
  let cast:ReturnType<typeof freezePerformancePlan>|undefined, castWarning:string|undefined;
  if(performancePlan)try{
    cast=freezePerformancePlan(performancePlan,latest?.versionNo,p.fps,sceneRows.map(s=>({id:s.slug,dur:s.durFrames})));
  }catch(error){castWarning=error instanceof Error?error.message:"表演计划已过期";}
  const resourceWorkflow = await readResourceWorkflow(ctx, projectId);
  const pending = await db.select().from(schema.reviews)
    .where(and(eq(schema.reviews.projectId, projectId), isNotNull(schema.reviews.nextSceneId)))
    .orderBy(asc(schema.reviews.id));
  const timing = pending.length ? buildResolveScenes(sceneRows, p.fps, parseFormats(p.formatsJson)) : [];
  const reviewFeedback = pending.flatMap(review => {
    const scene = sceneRows.find(s => s.id === review.nextSceneId);
    if (!scene) return [];
    // A cut or reorder can move an absolute frame to another scene after the review.
    let moment = review.moment.trim();
    if (moment) {
      try {
        if (resolveMomentAddress(timing, p.fps, moment).scene_slug !== scene.slug) moment = "";
      } catch { moment = ""; }
    }
    return [{ review_id: review.id, scene_id: scene.slug, moment,
      problem: review.problem, change_needed: review.changeNeeded, keep: review.keep,
      verify: review.criterion.trim() || "对照修改前后的同一画面，核对改动和保留项" }];
  });
  const sceneResourcePlans = resourceWorkflow ? undefined : await readSceneResourcePlans(ctx, sceneRows);
  const resourceUnits = sceneResourcePlans && [...sceneResourcePlans.values()].some(plan => plan.selected.length)
    ? await currentSceneResourceUnits(ctx, p) : undefined;
  const capabilityRows = (await db.select().from(schema.capabilities)).filter(row => !isRetiredCatalogCapability(row));
  const availableUnits = capabilityRows.some(c => isBuiltInUnitKind(c.kind))
    ? new Map((await loadDesignUnits(ctx)).units.filter(unit => unit.origin === "manifest" && unit.status === "verified" &&
      unit.body["production_ready"] && !unit.open_case_ids.length).map(unit => [unit.ref, unit.content_hash]))
    : new Map<string, string>();
  type AvailableCapability = (typeof capabilityRows)[number] & { reusableUnit?: NonNullable<ReturnType<typeof builtInUnitRef>> };
  const caps = capabilityRows.flatMap<AvailableCapability>(c => {
    // The core policy is frozen separately and must not change legacy plan fingerprints.
    if (!resourceWorkflow && c.slug === masterPolicy.skill && c.kind === "skill") return [];
    if (resourceWorkflow && resourceWorkflow.ref !== `db:capabilities/${c.slug}`) return [];
    if (!isBuiltInUnitKind(c.kind)) return [c];
    const ref = builtInUnitRef({ kind: c.kind, interfaces: parseInterfaces(c.interfacesJson) });
    return ref && availableUnits.get(ref.path) === ref.content_hash ? [{ ...c, reusableUnit: ref }] : [];
  });
  const ds = p.designSystemId ? findDesignSystem(p.designSystemId, designSystemsDir(ctx)) : undefined;
  const scriptStyle = findScriptStyle(p.scriptStyle);
  const receipts = await receiptsSummary(ctx, projectId);
  // 经验自动带入：项目目标与场景计划匹配 triggers（候选不带入）。
  const lessonRows = await db.select().from(schema.lessons);

  // 指定时只带选中项；未指定的旧项目沿用全部带入。
  const allColorRows = await db
    .select()
    .from(schema.colorSchemes)
    .where(eq(schema.colorSchemes.projectId, projectId))
    .orderBy(asc(schema.colorSchemes.id));
  const activeColor = allColorRows.find(row => row.isSelected);
  const colorRows = activeColor ? [activeColor] : allColorRows;
  const regularCaps = caps.filter(c => !c.reusableUnit);
  const checksArr = regularCaps.flatMap((c) =>
    parseStringArray(c.checksJson).map((t) => `${c.name}: ${t}`),
  );
  const designContracts = await readDesignContracts(ctx, projectId);
  // 设计系统栈（综合体第 4 期）：项目保存过栈才冻结解析结果；没有栈的项目任务包与以前完全一样。
  const stackRecord = await readProjectStack(ctx, projectId);
  const stageRecord = readStageSelection(p.stageStyleJson);
  const stageSelection = stageRecord.version ? stageRecord.stages : undefined;
  const directionGoal = directionText(p);
  const matched = matchLessonsForScenes(sceneRows, ordinaryLessons(lessonRows,p.stageStyleJson), directionGoal);
  const stageStyle = await readProjectStageStyle(ctx,stageSelection,false,stageRecord.digests ?? {});
  const stackResolved = stackRecord ? await resolveDesignStack(ctx, stackRecord.stack, resourceWorkflow ? "" : stackCorpus(p, latest?.script ?? "", sceneRows)) : null;
  const continuity = checkContinuity(sceneRows, p.fps, p.filmType, p.goal);
  // 创作简报：只在设了项目类型时组装并带入任务包，没设类型的项目任务包与以前一致
  const semantic=readProjectSemantic(ctx,p);
  const brief = p.filmType
    ? buildCreativeBrief({
        goal:directionGoal, filmType: p.filmType, semantic, fps: p.fps, scenes: sceneRows, units: (await loadDesignUnits(ctx)).units, continuity,
        stackStyles: (stackResolved?.selected_units ?? []).filter((item) => item.kind === "style").map((item) => ({ id: item.id, system_id: item.system_id })),
      })
    : null;
  const filmTypeFocus = filmTypeFocusField(p.filmType, inferPackFocusStage(p, sceneRows.length, latest?.script ?? ""));
  const kickoff=p.creativePathGroupId ? await readPathKickoff(ctx,projectId) : null;
  const creativeIntent = adoptedIntent(p.imaginationJson);
  const requirements=explicitRequirements(p.imaginationJson);
  const handoff=prepareDelivery(p,kickoff);
  const diffusion=readDiffusion(p.diffusionJson);
  const selectedStyle=diffusion&&diffusion.goal===p.goal&&p.projectMode!=="reverse"
    ? resolveSelectedStyle(ctx,diffusion.fields.style?.ref) : undefined;
  const pack = {
    ...(diffusion&&diffusion.goal===p.goal&&p.projectMode!=="reverse"&&{diffusion}),
    ...(selectedStyle&&{selected_style:selectedStyle}),
    ...(castWarning?{performance_plan_warning:castWarning}:{}),
    ...(storyEventTrack?{story_event_track:storyEventTrack}:{}),
    ...(storyEventWarning?{story_event_track_warning:storyEventWarning}:{}),
    ...((handoff.items.length||handoff.awaiting_confirmation)&&{production_handoff:handoff}),
    ...(kickoff && {creative_path_kickoff:kickoff,
      creative_path_snapshot:pathSummary(kickoff.work_order,kickoff.brief_revision)}),
    ...(creativeIntent && {creative_intent:creativeIntent}),
    ...(requirements && {creative_requirements:requirements}),
    format: "creative-harness/mograph-pack@1",
    model:
      "图层地址 <scene>.<layer>.<路径>，派生时刻 <layer>In/Settled/Out，时间轴与声音使用结构化数据",
    ...(reviewFeedback.length ? { review_feedback: reviewFeedback } : {}),
    generated_at: new Date().toISOString(),
    processing_order: processingOrder,
    master_review: masterPolicy,
    basic_element_motion: basicElementMotion,
    ...(resourceWorkflow && { resource_workflow: {
      ...resourceWorkflow, selection: "explicit",
      note: "用户指定整套制作工作流。按该包的入口与内部流程进行，所需资源在具体场景落实时由该工作流决定。场景自动选用暂停。",
    } }),
    ...(designContracts.length ? { designContracts } : {}),
    title: p.name,
    fps: p.fps,
    formats: parseFormats(p.formatsJson),
    design:
      colorRows.length > 0
        ? {
            colorSchemes: colorRows.map((r) => {
              const o = colorSchemeOut(r);
              return {
                id: o.id,
                seed: o.seed,
                variant: o.variant,
                light: o.light,
                dark: o.dark,
                ...(o.palette ? { palette: o.palette } : {}),
                ...(o.selected ? { selected: true } : {}),
              };
            }),
          }
        : {},
    // 项目选了设计系统才有此段：按路径真实引用工作区内的本地契约文件，执行侧据此读取
    ...(ds
      ? {
          designSystem: {
            id: ds.id,
            name: ds.name,
            source: ds.source,
            designMd: `design-systems/${ds.id}/DESIGN.md`,
            tokens: `design-systems/${ds.id}/${ds.tokensFile}`,
          },
        }
      : {}),
    visual_direction: brief?.direction ?? directionFor(directionGoal, sceneRows),
    ...(brief ? { brief } : {}),
    ...(filmTypeFocus ? { film_type_focus: filmTypeFocus } : {}),
    ...(semantic&&{semantic}),
    ...(stageSelection && { stage_style:stageStyle.phases, stage_style_unavailable:stageStyle.unavailable }),
    ...(stackResolved
      ? {
          designStack: {
            version: stackRecord!.version,
            ...stackResolved.resolution,
            selected_units: resourceWorkflow ? [] : stackResolved.selected_units,
            review_pending: resourceWorkflow ? [] : stackResolved.review_pending,
            note: "designStack 为组包时冻结的设计系统栈：layers 从低到高，靠后的优先；selected_units 为按项目目标与场景文本命中的单元（版本与内容哈希已冻结）；conflicts 为同 id 覆盖、排除、钉选和互斥停用记录（互斥只警告，保留栈顶或钉选一方）；review_pending 为其中正被审查池复核的单元，使用前先看案件；foundations 按栈顺序列出 DESIGN.md 与 Token 文件，以靠后的为准。",
          },
        }
      : {}),
    ...(scriptLayout.references.length ? { script_layout: { offsets: "utf16-normalized-lf", ...scriptLayout } } : {}),
    project: {
      id: p.id,
      goal: p.goal,
      // 项目类型：只在设置过时出现，没设类型的项目任务包与以前一致
      ...(p.filmType ? { film_type: p.filmType } : {}),
      ...(scriptStyle ? { script_style: scriptStyle } : {}),
      version: latest?.versionNo ?? null,
      script: latest?.script ?? "",
    },
    // 渐进式披露索引段（本轮新增段，位于 scenes 全文之前，其余段落位置不变）：
    // 轻量地图——执行者先读本段决定要不要展开 scenes 全文；与全文同源同批生成，计数必然一致。
    index: {
      project: p.name,
      fps: p.fps,
      formats: parseFormats(p.formatsJson),
      scenes: sceneRows.map((s) => {
        const layers = parseLayers(s.layersJson);
        const marks = parseMarks(s.marksJson);
        const ev = computeSceneEvents(
          layers,
          s.durFrames,
          p.fps,
          parseFormats(p.formatsJson),
        );
        return {
          id: s.slug,
          title: s.title,
          dur: s.durFrames,
          moments: [...Object.keys(ev.merged), ...marks.map((m) => m.name)],
        };
      }),
      checks_total: checksArr.length,
      checks_by_capability: regularCaps.flatMap((c) => {
        const n = parseStringArray(c.checksJson).length;
        return n > 0 ? [{ capability: c.slug, name: c.name, count: n }] : [];
      }),
      capabilities: caps.map((c) => c.slug),
      color_scheme_seeds: colorRows.map((r) => r.seed),
      // 规划阶段的连贯与节奏检查（只提示）：交接处衔接、时长差、静止段落
      continuity,
      note: "index 为轻量索引（渐进式披露）：先读本段决定要不要展开 scenes 全文；场景、时刻名与 checks 与下方全文同源生成、计数一致。",
    },
    scenes: sceneRows.map((s, index) => {
      const {reverse_source, ...carry} = parseCarry(s.carryJson);
      const directorReference = parsedDirectorReference(s.directorReferenceJson);
      const performance = carry.performance_handoff ? readPerformanceHandoff(s.intent, s.motion, carry.out) : undefined;
      const next = sceneRows[index + 1];
      const transition = next && parseSceneTransitions(s.carryJson).find(item => item.to_scene_id === next.id);
      const layers = parseLayers(s.layersJson);
      const marks = parseMarks(s.marksJson);
      const cues = parseCues(s.cuesJson);
      const requestedResources = frozenSceneResources(sceneResourcePlans?.get(s.id), s);
      const availableResources = requestedResources.filter(item => resourceUnits && isCurrentSceneResource(item, resourceUnits));
      const ev = computeSceneEvents(
        layers,
        s.durFrames,
        p.fps,
        parseFormats(p.formatsJson),
      );
      return {
        id: s.slug,
        title: s.title,
        dur: s.durFrames,
        why: s.intent,
        style: s.style,
        ...(s.styleRef&&{style_ref:s.styleRef}),
        camera: s.camera,
        motion: s.motion,
        material: s.material,
        sound: s.sound,
        ...(directorReference && { director_reference: directorReference }),
        ...(s.directorNote && { director_note: s.directorNote }),
        ...(s.directorSoundResourcesJson!=="[]" && {director_sound_resources: parsedAnnotationResources(s.directorSoundResourcesJson)}),
        ...(requestedResources.length ? { resource_selection: {
          selected: availableResources.filter(item => item.selection !== "reference"),
          references: availableResources.filter(item => item.selection === "reference"),
          unavailable: requestedResources.filter(item => !availableResources.includes(item)).map(item => ({ title: item.title, ref: item.ref })),
          note: "仅在本场景使用。组件项按 component.file 和用途调用；references 只供参考与试制，正式执行不自动使用。",
        } } : {}),
        layers: layers.map((l, i) => ({
          id: l.id,
          type: l.type,
          content: l.content,
          at: l.at,
          in: normAnim(l.in),
          out: normAnim(l.out),
          formats: l.formats ?? {},
          units: ev.layerComputed[i]?.units ?? 1,
          spring_frames: ev.layerComputed[i]?.springFrames ?? null,
          moments: ["In", "Settled", "Out"]
            .map((suffix) => `${l.id}${suffix}`)
            .filter((n) => n in ev.merged),
        })),
        marks: marks.map((m) => ({
          name: m.name,
          frame: m.frame,
          note: m.note,
          // 标记载荷：有值才带（普通标记不带这两字段）；生成执行单时带载荷的标记会转成预置批注
          ...(m.prompt ? { prompt: m.prompt } : {}),
          ...(m.skillId ? { skillId: m.skillId } : {}),
          ...(m.source_mark && {source_mark:m.source_mark}),
        })),
        // 各格式各自的事件表 + 保守合并后的时刻表（自定义标记并入 moments，与原项目 scene.events 覆盖同位）
        eventsByFormat: ev.byFormat,
        moments: {
          ...ev.merged,
          ...Object.fromEntries(marks.map((m) => [m.name, m.frame])),
        },
        cues,
        // 挂载的参考指南与设计资料：执行侧按 path 读全文，未挂时为空数组
        guides: parseGuideIds(s.guidesJson).flatMap((id) => {
          const g = findGuide(id);
          if (g) return [{ id: g.id, title: g.title, path: `guides/${g.id}.md` }];
          const parsed = parseAssetRef(id);
          if (parsed.kind === "resource" || parsed.kind === "bare") {
            const resources = availableDesignResources(ctx.paths.library, undefined, ctx.paths.data);
            const entry = resources.get(parsed.id);
            if (entry || parsed.kind === "resource") {
              return [{
                id: `resource:${parsed.id}`,
                title: entry?.title ?? parsed.id,
                path: `guides/design-assets/${parsed.id}/prompt.md`,
                kind: "resource" as const,
              }];
            }
          }
          return [];
        }),
        addresses: sceneAddresses(s.slug, layers),
        constraints: {
          keep: s.keep ? [s.keep] : [],
          avoid: s.avoid ? [s.avoid] : [],
        },
        // 衔接：只在填写过时出现，没写衔接的旧场景任务包与以前一致
        ...(carryIsEmpty(carry) ? {} : { carry }),
        ...(reverse_source && {reverse_source}),
        ...(performance ? { performance_handoff: performance, performance_scene_id: s.id } : {}),
        ...(cast&&Object.hasOwn(cast,s.slug)?{performance_assets:cast[s.slug]}:{}),
        ...(transition && next ? { transition_to_next: { scene_id: next.slug, resource: transition.resource } } : {}),
      };
    }),
    capabilities: caps.map(c => ({ id: c.slug, use: c.status === "wired" ? "wired" : "manual", ...(isWiredUnverified(c) ? { wired_unverified: true } : {}),
      ...(c.reusableUnit ? { reusable_unit: { ...c.reusableUnit, version: c.version } } : {}) })),
    checks: checksArr,
    // 已执行证据：本项目登记过的时刻验证收据汇总（按场景计数、最近执行时间与验证状态）
    receipts,
    // 经验自动带入（组包时按当前经验状态与 triggers 匹配冻结进包/快照）：
    // lessons = 命中的已验证经验（执行时照做），knownFailures = 命中的失败经验（反模式警告，避开重走）
    lessons: matched.lessons,
    knownFailures: matched.knownFailures,
    lessons_note:
      "组包时用项目目标、场景意图、视听设计的正向描述、保留项、图层内容及声音 cue 标识匹配经验触发词。已验证经验进入 lessons，失败做法进入 knownFailures，候选可主动检索。matchedBy 列出命中的触发词。",
  };
  return pack;
}
