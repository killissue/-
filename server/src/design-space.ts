import {boards,propagate} from "../../shared/sketch-boards";
import {CanvasWriteError} from "../../shared/canvas-write-error";
import {resolveSketchCast} from "../../shared/sketch-light";
import {readableParameterIssues} from "./actions/lib/audit";
import {freezeStoryEventTrack} from "../../shared/story-event-track";
import {freezePerformancePlan} from "../../shared/performance-assets";
import {pinPerformanceAssets} from "./actions/lib/performance-assets";
import { designPaperRevisionSchema, type AnnotationPaper, type AnnotationPaperPointer } from "../../shared/annotation-paper";
import { sketchDocumentSchema } from "../../shared/design-sketch";
import { motionReferences } from "../../shared/sketch-motion";
import {scriptRelationGraphSchema} from "../../shared/script-relation-graph";
import { verifyReferenceSource } from "./reference-evidence";
import {updateDrawing} from "../../shared/draw-sketch";
import { mediaFormat } from "../../shared/media";
import { and, asc, desc, eq } from "drizzle-orm";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { z, defineAction, type Ctx } from "../../runtime/actions";
import { paperBranchSchema, blankDesign, designOperationSchema, designStateSchema, designViewSchema, designId, featureMap, propertyKey, mediaRef, type DesignState } from "../../shared/design-space";
import { activeRules, applyDesignOperation, designBasis, designHash, designIndex, designProjection, newSegment, optionFor } from "./design-rules";
import * as schema from "./schema";
import { scriptParagraphs, scriptParagraphSource, type ScriptParagraph } from "../../shared/script-paragraphs";
import { diffServerScriptParagraphs } from "./script-paragraph-diff";
import { normalizeScript } from "../../shared/text-review";
import type { MotionReference } from "../../shared/motion-reference";
import { motionFps } from "../../shared/motion-reference";
import { readCollectionEntry } from "./collections";
import { musicAnalysisSchema, musicFrame, musicKey, type MusicReference } from "../../shared/music-timing";
import { readMusicAnalysis } from "./music-analysis";
import { effectRecipeSchema } from "../../shared/effect-tuning";

const revisionEvent = z.object({ branch:paperBranchSchema.optional(), kind: z.string(), actor: z.enum(["user", "ai"]), affected: z.array(z.string()), mapping: z.record(z.string(), z.array(z.string())) });
export const designBackupSchema = z.object({ project_id: z.number().int().positive(), revision: z.number().int().positive(), at: z.iso.datetime(), event: revisionEvent, state: designStateSchema });
const projectId = z.number().int().positive();
const getProjectArgs = z.object({ project_id: projectId });
const db = (ctx: Ctx) => ctx.db<typeof schema>();
type SourceVersions = Awaited<ReturnType<typeof readSources>>;

function markMissingSources(state: DesignState, sources: SourceVersions) {
  for (const part of state.segments) {
    if (part.source.kind !== "manual" && !sources.external.has(part.source.ref)) sources.external.set(part.source.ref, "missing");
  }
}

export async function readDesignLatest(ctx: Ctx, projectId: number) {
  const [row] = await db(ctx).select().from(schema.designRevisions).where(eq(schema.designRevisions.projectId, projectId)).orderBy(desc(schema.designRevisions.revision)).limit(1);
  return { revision: row?.revision ?? 0, state: row ? designStateSchema.parse(JSON.parse(row.stateJson)) : blankDesign() };
}

export function appliedScriptParagraphs(state: DesignState, projectId: number, version: number, paragraphs: readonly ScriptParagraph[]) {
  const byRange = new Map(paragraphs.map(paragraph => {
    const { start, end } = scriptParagraphSource(paragraph);
    return [`${start}:${end}`, paragraph] as const;
  }));
  const applied = new Set<number>();
  for (const part of state.segments) {
    const source = part.source;
    if (source.kind !== "script" || source.ref !== `script:${projectId}` || source.revision !== String(version)) continue;
    const paragraph = byRange.get(`${source.start}:${source.end}`);
    if (paragraph && normalizeScript(part.text).trim() === normalizeScript(paragraph.text).trim()) applied.add(paragraph.start);
  }
  return applied;
}

export async function readDesignSketch(ctx: Ctx, projectId: number, sketchId: string, revision: number) {
  const [row] = await db(ctx).select({ state: schema.designRevisions.stateJson }).from(schema.designRevisions)
    .where(and(eq(schema.designRevisions.projectId, projectId), eq(schema.designRevisions.revision, revision))).limit(1);
  const draft = row && designStateSchema.parse(JSON.parse(row.state)).sketches?.find(item => item.id === sketchId && item.revision === revision);
  if (!draft) throw new Error("找不到指定版本的草图");
  const { sketch } = draft;
  return { sketch, sketch_id: draft.id, title: sketch.title, anchor: sketch.anchor,
    design_revision: revision, keyframe_count: sketch.keyframes.length };
}

export async function resolveAnnotationPaper(ctx:Ctx, projectId:number, pointer:AnnotationPaperPointer):Promise<AnnotationPaper> {
  const {sketch_id,design_revision,motion}=pointer;
  const {sketch,title}=await readDesignSketch(ctx,projectId,sketch_id,design_revision);
  if(!motion)return {sketch_id,design_revision,title};
  const found=motionReferences(sketch,sketch_id,design_revision).find(item=>item.shape_id===motion.shape_id&&item.end_id===motion.end_id);
  if(!found)throw new Error("这个稿纸版本没有指定动作，请重新选择。");
  return {sketch_id,design_revision,title,motion:{
    shape_id:found.shape_id,end_id:found.end_id,name:found.to.name,start:found.start,end:found.end,fps:found.fps,
  }};
}

async function readSources(ctx: Ctx, id: number) {
  const [scenes, [version], annotations, [project]] = await Promise.all([
    db(ctx).select().from(schema.scenes).where(eq(schema.scenes.projectId, id)).orderBy(asc(schema.scenes.sortOrder), asc(schema.scenes.id)),
    db(ctx).select().from(schema.projectVersions).where(eq(schema.projectVersions.projectId, id)).orderBy(desc(schema.projectVersions.versionNo)).limit(1),
    db(ctx).select({ id: schema.annotations.id, reqVersion: schema.annotations.reqVersion }).from(schema.annotations).where(eq(schema.annotations.projectId, id)),
    db(ctx).select({fps:schema.projects.fps}).from(schema.projects).where(eq(schema.projects.id,id)).limit(1),
  ]);
  const external = new Map<string, string>();
  for (const scene of scenes) external.set(`scene:${scene.id}`, scene.updatedAt.toISOString());
  if (version) external.set(`script:${id}`, String(version.versionNo));
  for (const note of annotations) external.set(`annotation:${note.id}`, String(note.reqVersion));
  return { scenes, version, external, fps:project?.fps??30 };
}

function view(project_id: number, revision: number, state: DesignState, sources: SourceVersions) {
  markMissingSources(state, sources);
  let story_event_status:{state:"current"|"stale";reason?:string}|undefined;
  if(state.story_event_track)try{
    freezeStoryEventTrack(state.story_event_track,sources.version?.versionNo,sources.fps,sources.scenes.map(s=>({id:s.slug,dur:s.durFrames})),state.script_relation_graph);
    story_event_status={state:"current"};
  }catch(error){story_event_status={state:"stale",reason:error instanceof Error?error.message:"事件轨已过期"};}
  return { project_id, revision, fps:sources.fps, script_version:sources.version?.versionNo, state, story_event_status, statuses: designProjection(state, sources.external), scenes: sources.scenes.map(({ id, title }) => ({ id, title })) };
}

function readableBatches(raw: string) {
  try { return z.array(z.object({ id: z.string(), outputs: z.array(z.object({ ref: z.string(), label: z.string() })) })).parse(JSON.parse(raw)); }
  catch { return []; }
}

const isFilePreview = (ref: string) => mediaFormat(ref)?.preview === true && /^deliverables\/(?:[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/iu.test(ref);

function motionSummary(reference: MotionReference) {
  const {analysis,...source}=reference;
  return {...source,analysis_id:analysis.id,sample_fps:motionFps,range:analysis.range,frames:analysis.frames,
    points:analysis.points.map(({kind,frame,evidence})=>({kind,frame,...(evidence ? {
      evidence_frames:[evidence.before.frame,frame,evidence.after.frame],
      ...(evidence.reversal ? {screen_reversal:evidence.reversal} : {}),
    } : {})})),
    interpretation:"像素变化候选（非已确认动作）。屏幕位移支持也可能来自运镜，确认前须回看原片。"};
}

function musicSummary(reference:MusicReference,fps:number) {
  return {...reference,fps,marks:reference.marks.map(mark=>({...mark,frame:musicFrame(reference.start_frame,mark.ms,fps)}))};
}

export async function readDesignContracts(ctx: Ctx, project: number) {
  const { state, revision } = await readDesignLatest(ctx, project);
  if (!state.segments.some(part => part.confirmation)) return [];
  const sources = await readSources(ctx, project);
  const current = view(project, revision, state, sources);
  return current.statuses.flatMap(status => {
    if (!status.contract_active) return [];
    const segment = state.segments.find(part => part.id === status.id)!;
    const approval = segment.confirmation!;
    const option = optionFor(segment)!;
    return [{ ...approval, current_basis: status.fingerprint, current_dependencies: status.dependencies, candidate_title: option.title,
      ...(approval.reference_measurement ? { reference_scene_slug: sources.scenes.find(scene => scene.id === segment.scene_id)?.slug ?? null } : {}),
      ...(segment.motion_reference ? {motion_reference:motionSummary(segment.motion_reference)} : {}),
      ...(segment.music_reference ? {music_reference:musicSummary(segment.music_reference,current.fps)} : {}),
      ...(segment.effect_tuning ? {effect_tuning:segment.effect_tuning} : {}),
      ...(option.visual ? { visual: option.visual } : {}) }];
  });
}

export const scriptRelationGraphActions = {
  getScriptRelationGraph: defineAction({
    readOnly: true,
    description:"读取文稿的编导关系图（工作指导，不是视觉规划目标）；可核对冻结执行单的文稿版本。",
    request:getProjectArgs.extend({expected_script_version:z.number().int().positive().optional(),expected_graph_revision:z.number().int().positive().optional()}),
    response:z.object({graph:scriptRelationGraphSchema.nullable(), status:z.enum(["absent","current","stale"]),
      script_version:z.number().int().positive().nullable(),design_revision:z.number().int().nonnegative()}),
    async handler(ctx,args){
      const [latest,[version]]=await Promise.all([
        readDesignLatest(ctx,args.project_id),
        db(ctx).select({no:schema.projectVersions.versionNo}).from(schema.projectVersions)
          .where(eq(schema.projectVersions.projectId,args.project_id)).orderBy(desc(schema.projectVersions.versionNo)).limit(1),
      ]);
      const graph=latest.state.script_relation_graph??null;
      const source={script_version:version?.no??null,design_revision:latest.revision};
      if(!graph)return {...source,graph,status:"absent" as const};
      if((args.expected_script_version&&graph.script_version!==args.expected_script_version)||(args.expected_graph_revision&&graph.graph_revision!==args.expected_graph_revision))
        return {...source,graph:null,status:"stale" as const};
      return {...source,graph,status:graph.script_version===version?.no?"current" as const:"stale" as const};
    },
  }),
};

const designSpaceApplyRequest=getProjectArgs.extend({ expected_revision: z.number().int().nonnegative(), actor: z.enum(["user", "ai"]).default("user"), operation: designOperationSchema }).strict();

function assertSketchLocksUnchanged(previous:z.infer<typeof sketchDocumentSchema>,next:z.infer<typeof sketchDocumentSchema>) {
  for(const before of previous.keyframes) {
    const frame=next.keyframes.find(item=>item.id===before.id);
    if(before.lockBackground&&(!frame?.lockBackground||frame.background!==before.background||frame.frame!==before.frame))
      throw new Error("AI 不能修改或移除已锁定背景");
    before.shapes.forEach((shape,index)=>{
      const locks=shape.locks;
      if(!locks.position&&!locks.color&&!locks.order)return;
      const replacement=frame?.shapes.find(item=>item.id===shape.id);
      if(!frame||!replacement||frame.frame!==before.frame||frame.section_id!==before.section_id||replacement.kind!==shape.kind)
        throw new Error("AI 不能移除已锁定的画布元素或移动其关键帧");
      if(locks.position&&(!replacement.locks.position||JSON.stringify([shape.x,shape.y,shape.w,shape.h,shape.rotation,shape.primitive,shape.pose,shape.motion,shape.fontSize,shape.letterSpacing,shape.textAlign,shape.inkGroup])
        !==JSON.stringify([replacement.x,replacement.y,replacement.w,replacement.h,replacement.rotation,replacement.primitive,replacement.pose,replacement.motion,replacement.fontSize,replacement.letterSpacing,replacement.textAlign,replacement.inkGroup])))
        throw new Error("AI 不能修改已锁定的位置或动作");
      if(locks.color&&(!replacement.locks.color||JSON.stringify([shape.fill,shape.stroke,shape.opacity,shape.surface,shape.border,shape.shadow,shape.font,shape.fontWeight,shape.cast])
        !==JSON.stringify([replacement.fill,replacement.stroke,replacement.opacity,replacement.surface,replacement.border,replacement.shadow,replacement.font,replacement.fontWeight,replacement.cast])))
        throw new Error("AI 不能修改已锁定的颜色或质感");
      if(locks.color&&JSON.stringify(resolveSketchCast(previous.light,shape))!==JSON.stringify(resolveSketchCast(next.light,replacement)))
        throw new Error("统一光源会改变已锁定元素的投影，请先确认或解锁该元素");
      if(locks.order&&(!replacement.locks.order||frame.shapes.indexOf(replacement)!==index||shape.inkGroup!==replacement.inkGroup))
        throw new Error("AI 不能修改已锁定的图层顺序");
    });
  }
}

export async function applyDesignSpaceEdit(ctx:Ctx,args:z.output<typeof designSpaceApplyRequest>,aiSketchRevision?:number|null,replaceLive=false) {
      const database = db(ctx);
      const [project] = await database.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, args.project_id));
      if (!project) throw new Error("项目不存在");
      const [loaded, sources] = await Promise.all([readDesignLatest(ctx, args.project_id), readSources(ctx, args.project_id)]);
      const { operation: op, actor } = args;
      const canvas=op.kind==="sketch"||op.kind==="sketch_draw";
      const beforeDraft=canvas?loaded.state.sketches?.find(d=>d.id===op.sketch_id):undefined;
      const beforeReceipt=beforeDraft?{sketch_revision:beforeDraft.revision,...(beforeDraft.live?{session:{id:beforeDraft.live.session,status:beforeDraft.live.status}}:{})}:{};
      const rejected=op.kind==="sketch_draw"&&op.step.phase==="stroke"?[...new Set([...op.step.shapes.map(s=>s.id),...op.step.updates.map(s=>s.id),...(op.step.motion_scripts??[]).map(s=>s.id)])].slice(0,24):canvas?[op.sketch_id]:[];
      let persisted=false;
      try {
      if(actor==="ai"&&op.kind==="sketch_draw"&&op.step.phase==="stroke"){
        const id=op.step.step_id;
        const draft=loaded.state.sketches?.find(x=>x.id===op.sketch_id);
        const saved=draft?.live?.session===op.session_id?draft.live.steps.find(x=>x.id===id):undefined;
        if(saved){
         if(saved.digest===designHash(op.step))return view(args.project_id,loaded.revision,loaded.state,sources);
         throw new Error(saved.digest?"step_id 已被不同内容使用："+id+"；请换新 ID 后提交":"旧版 step_id 无内容指纹："+id+"；请先核对已保存画布再继续，不盲目重试");
        }
      }
      if (loaded.revision !== args.expected_revision) {
        if(canvas)throw new CanvasWriteError({code:"canvas_revision_conflict",message_zh:"设计空间已有新修订：当前 "+loaded.revision+"，提交 "+args.expected_revision+"。本次未写入。",expected:loaded.revision,got:args.expected_revision,revision:loaded.revision,...beforeReceipt,rejected,fix_hint:"用当前 revision 重读或恢复目标会话后再提交；不要重复添加已保存的元素。"});
        throw new Error("设计空间已有新修订，请刷新后再提交");
      }
      let state = loaded.state;
      const at = new Date().toISOString();
      let result = { touched: [] as string[], mapping: {} as Record<string, string[]> };
      if (op.kind === "initialize") {
        if (actor !== "user" || state.segments.length || state.archived.length) throw new Error("仅允许用户初始化空白段落列表");
        if (op.from === "scenes") state.segments = sources.scenes.map(scene => {
          const content = (scene.intent || scene.title).trim();
          return newSegment(scene.title, content, scene.id, { kind: "scene", ref: `scene:${scene.id}`, revision: scene.updatedAt.toISOString(), start: 0, end: content.length });
        });
        else if (sources.version) {
          const version = sources.version;
          state.segments = scriptParagraphs(version.script).map((paragraph, index) =>
            newSegment(`文案第 ${index + 1} 段`, paragraph.text.trim(), null, {
              kind: "script", ref: `script:${args.project_id}`, revision: String(version.versionNo), ...scriptParagraphSource(paragraph),
            }));
        }
        if (!state.segments.length) throw new Error("所选来源暂无可导入段落");
        result.touched = state.segments.map(segment => segment.id);
      } else if (op.kind === "restore") {
        if (actor !== "user" || op.revision >= loaded.revision) throw new Error("请选择一个更早的修订");
        const [saved] = await database.select().from(schema.designRevisions).where(and(eq(schema.designRevisions.projectId, args.project_id), eq(schema.designRevisions.revision, op.revision)));
        if (!saved) throw new Error("找不到指定设计修订");
        state = designStateSchema.parse(JSON.parse(saved.stateJson));
        state.sketches = loaded.state.sketches;
        const priorIds = new Set([...state.segments, ...state.archived].map(part => part.id));
        for (const part of [...loaded.state.segments, ...loaded.state.archived]) {
          if (!priorIds.has(part.id)) { state.archived.push(part); result.mapping[part.id] = []; continue; }
          const restored = [...state.segments, ...state.archived].find(item => item.id === part.id)!;
          const candidateKeys = new Set(restored.candidates.map(item => `${item.id}:${item.revision}`));
          restored.candidates.push(...part.candidates.filter(item => !candidateKeys.has(`${item.id}:${item.revision}`)));
        }
        result.touched = state.segments.map(part => part.id);
      } else if (op.kind === "adopt_script_paragraph") {
        if (actor !== "user") throw new Error("采用新版文案段落需要用户确认");
        const part=state.segments.find(item=>item.id===op.segment_id);
        if (op.segment_id && part?.source.kind!=="script") throw new Error("此段落没有项目文案来源");
        if (sources.version?.versionNo!==op.version) throw new Error("文案已有新版本，请重新对照");
        const paragraphs=scriptParagraphs(sources.version.script);
        const paragraph=paragraphs.find(item=>item.start===op.start);
        if (!paragraph) throw new Error("所选段落不在当前文案中");
        const text=paragraph.text.trim();
        if (text.length>15000) throw new Error("该段正文超过 15000 字符，请先在项目文案中分段");
        const source={kind:"script" as const,ref:`script:${args.project_id}`,revision:String(op.version),...scriptParagraphSource(paragraph)};
        if (part) {
          part.text=text;
          part.source=source;
          result.touched=[part.id];
        } else {
          if (appliedScriptParagraphs(state,args.project_id,op.version,paragraphs).has(paragraph.start)) throw new Error("该文案段落已采用，请重新选择");
          const added=newSegment(paragraph.title,text,null,source);
          state.segments.push(added);
          result.touched=[added.id];
        }
      } else if (op.kind === "effect_tuning") {
        const part=state.segments.find(item=>item.id===op.segment_id);
        const tuning=op.tuning;
        if(!part) throw new Error("特效配方指定的设计段落不存在");
        const [run]=await database.select().from(schema.runs).where(and(eq(schema.runs.id,tuning.run_id),eq(schema.runs.projectId,args.project_id)));
        const batch=run&&readableBatches(run.batchesJson).find(entry=>entry.id===tuning.batch_id);
        if(!batch?.outputs.some(item=>item.ref===tuning.ref)) throw new Error("仅能保存本项目已交付的特效配方");
        const root=await realpath(ctx.paths.deliverables);
        const recipePath=await realpath(resolve(root,tuning.ref.slice("deliverables/".length)));
        const location=relative(root,recipePath);
        if(!location||location===".."||/^\.\.[\\/]/.test(location)||isAbsolute(location)||(await stat(recipePath)).size>16_000) {
          throw new Error("特效配方文件无效");
        }
        const recipe=effectRecipeSchema.parse(JSON.parse(await readFile(recipePath,"utf8")));
        if(recipe.segment_id!==part.id) throw new Error("特效配方与设计段落不一致");
        part.effect_tuning=tuning;
        result.touched=[part.id];
      } else if (op.kind === "music_reference") {
        const part=state.segments.find(item=>item.id===op.segment_id);
        if(!part) throw new Error("设计段落不存在或已归档");
        if(op.reference) {
          const analysis=await readMusicAnalysis(ctx.paths.data,op.reference.key);
          const marks=[...op.reference.marks].sort((a,b)=>a.ms-b.ms||a.kind.localeCompare(b.kind));
          const beats=new Set(analysis.beats),onsets=new Set(analysis.onsets);
          if (marks.some(mark=>!(mark.kind==="beat"?beats:onsets).has(mark.ms))) throw new Error("有标记不属于这段参考音乐的分析结果");
          part.music_reference={...op.reference,marks,bpm:analysis.bpm,duration_ms:analysis.duration_ms,version:analysis.version};
        } else delete part.music_reference;
        result.touched=[part.id];
      } else if (op.kind === "motion_reference") {
        const part=state.segments.find(item=>item.id===op.segment_id);
        if(!part) throw new Error("设计段落不存在或已归档");
        if(op.reference) {
          const collection=await readCollectionEntry(ctx,op.reference.collection_id);
          if(collection.kind!=="video"||collection.motion?.id!==op.reference.analysis_id) {
            throw new Error("拆解结果已有变化，请重新读取收藏再挂接");
          }
          if(!collection.motion.points.length) throw new Error("拆解尚无动作标记，请调整观察范围后重试");
          part.motion_reference={collection_id:collection.id,title:collection.title,analysis:collection.motion,target_start_frame:op.reference.target_start_frame};
        } else delete part.motion_reference;
        result.touched=[part.id];
      } else if(op.kind==="performance_plan"){
        if(op.plan){
          if(op.plan.script_version!==sources.version?.versionNo)throw Error("文稿版本已变化，请先重读源文稿");
          const saved=await pinPerformanceAssets(ctx,op.plan,loaded.revision+1);
          freezePerformancePlan(saved,sources.version?.versionNo,sources.fps,sources.scenes.map(s=>({id:s.slug,dur:s.durFrames})));
          state.performance_plan=saved;
          result.touched=saved.shots.map(s=>s.scene_id);
        } else delete state.performance_plan;
      } else if(op.kind==="story_event_track"){
        if(op.track){
          const saved={...op.track,track_revision:loaded.revision+1};
          freezeStoryEventTrack(saved,sources.version?.versionNo,sources.fps,sources.scenes.map(s=>({id:s.slug,dur:s.durFrames})),state.script_relation_graph);
          state.story_event_track=saved;
          result.touched=saved.track.shots.map(s=>s.id);
        } else {
          result.touched=state.story_event_track?.track.shots.map(s=>s.id)??[];
          delete state.story_event_track;
        }
      } else if(op.kind==="script_relation_graph"){
        if(op.graph.script_version!==sources.version?.versionNo)throw Error("文稿版本已变化，请先重读源文稿");
        state.script_relation_graph={...op.graph,graph_revision:loaded.revision+1};
        result.touched=op.graph.edges.map(edge=>edge.id);
      } else if(op.kind==="sketch_draw"){
        if(op.step.phase==="stroke")for(const layer of op.step.layer_relations??[]){
          if(!layer.source)continue;
          const graph=state.script_relation_graph;
          if(!graph||graph.graph_revision!==layer.source.graph_revision||graph.script_version!==sources.version?.versionNo)
            throw Error("文稿关系图已过期，请先重读源图");
          const edge=graph.edges.find(item=>item.id===layer.source?.edge_id);
          if(!edge||!["occludes","in_front"].includes(edge.kind))throw Error("不能把非空间顺序关系绑定为叠放");
        }
        updateDrawing(state,op,actor,loaded.revision+1,op.step.phase==="stroke"?designHash(op.step):undefined);
        result.touched=[op.sketch_id];
      } else if (op.kind === "sketch") {
        if (actor !== "user" && aiSketchRevision === undefined) throw new Error("草图由用户保存");
        if(op.branch){
          if(op.branch.at>=op.sketch.frames)throw Error("版本定位帧超出稿纸范围");
          if(op.branch.parent!==null)await readDesignSketch(ctx,args.project_id,op.sketch_id,op.branch.parent);
        }
        const anchor = op.sketch.anchor;
        const stored = state.sketches?.find(item => item.id === op.sketch_id);
        if (aiSketchRevision !== undefined) {
          if ((stored?.revision ?? null)!==aiSketchRevision) throw new Error("草图目标已有变化，请重新读取");
          if (stored) {
            op.sketch=propagate(op.sketch,stored.sketch);
            const after=boards(op.sketch);
            for(const old of boards(stored.sketch)){
              const target=after.find(b=>b.id===old.id);
              if(!target)throw Error("AI 整稿更新必须保留已有画板，请先读取完整稿纸");
              assertSketchLocksUnchanged(old.paper,target.paper);
            }
          }
        }
        if(stored?.live?.status==="drawing"&&!(actor==="ai"&&replaceLive&&aiSketchRevision===stored.revision))throw new Error("AI 正在这份草图作画；先停止作画，或在当前修订用 put_sketch 的 replace_live:true 原子替换整稿");
        if (anchor?.kind === "segment" && !state.segments.some(item => item.id === anchor.segment_id) &&
          !(stored?.sketch.anchor?.kind === "segment" && stored.sketch.anchor.segment_id === anchor.segment_id)) {
          throw new Error("所引用的段落不在当前项目中");
        }
        state.sketches = [...(state.sketches ?? []).filter(item => item.id !== op.sketch_id),
          { id: op.sketch_id, revision: loaded.revision + 1, sketch: op.sketch }];
        result.touched = [op.sketch_id];
      } else {
        const sceneId = op.kind === "append" || op.kind === "edit" || op.kind === "remove_rule" ? op.scene_id : op.kind === "rule" ? op.rule.scene_id : null;
        if (sceneId && !sources.scenes.some(scene => scene.id === sceneId)) throw new Error("场景不属于当前项目");
        if (op.kind === "candidate") {
          const { preview, annotation, visual, reference_measurement } = op.candidate;
          if (reference_measurement && preview?.ref !== reference_measurement.ref) {
            throw new Error("参考实测须绑定本候选选择的项目视频预览");
          }
          if (visual?.stills.length && !preview) throw new Error("挂接关键帧时需要选择同一批次的预览");
          if (preview) {
            const [run] = await database.select().from(schema.runs).where(and(eq(schema.runs.id, preview.run_id), eq(schema.runs.projectId, args.project_id)));
            const batch = run && readableBatches(run.batchesJson).find(batch => batch.id === preview.batch_id);
            if (!isFilePreview(preview.ref) || !batch || !batch.outputs.some(item => item.ref === preview.ref)) throw new Error("预览必须来自本项目的有效批次");
            if (reference_measurement) await verifyReferenceSource(ctx.paths.deliverables, reference_measurement);
            if (visual?.stills.some(still => mediaFormat(still.ref)?.kind !== "image" || !isFilePreview(still.ref) || !batch.outputs.some(item => item.ref === still.ref))) {
              throw new Error("关键帧必须是同一预览批次中的静帧");
            }
          }
          if (annotation) {
            const [note] = await database.select().from(schema.annotations).where(and(eq(schema.annotations.id, annotation.annotation_id), eq(schema.annotations.projectId, args.project_id), eq(schema.annotations.runId, annotation.run_id)));
            if (!note || note.reqVersion !== annotation.req_version) throw new Error("批注引用不属于项目或要求版本已变化");
          }
        }
        if (op.kind === "confirm" || op.kind === "review_many") {
          const selectedIds = op.kind === "confirm" ? [op.segment_id] : op.segment_ids;
          for (const part of state.segments) {
            if (!selectedIds.includes(part.id)) continue;
            const measurement = optionFor(part)?.reference_measurement;
            if (measurement) await verifyReferenceSource(ctx.paths.deliverables, measurement);
          }
        }
        markMissingSources(state, sources);
        result = applyDesignOperation(state, op, actor, at, sources.external);
      }
      const revision = loaded.revision + 1;
      const event = { ...(op.kind==="sketch"&&op.branch?{branch:op.branch}:{}), kind: op.kind, actor, affected: [...new Set(result.touched)], mapping: result.mapping };
      const stateJson = JSON.stringify(designStateSchema.parse(state));
      if (stateJson.length > 4_000_000) throw new Error("设计空间已达单项目容量，请归并超长参考内容");
      await database.batch([
        database.insert(schema.designRevisions).values({ projectId: args.project_id, revision, at, eventJson: JSON.stringify(event), stateJson }),
        database.insert(schema.opLogs).values({ module: "design", action: "连续设计修订", targetType: "project", targetId: args.project_id,
          detail: `修订 ${revision} · ${op.kind} · ${event.affected.length} 段` }),
      ]);
      persisted=true;
      if(op.kind==="sketch_draw")ctx.invalidateQueries(["design-space","design-revisions"]);
      else ctx.invalidateQueries();
      return view(args.project_id, revision, state, sources);
      } catch(error) {
        if(!canvas||persisted||error instanceof CanvasWriteError)throw error;
        const message=error instanceof z.ZodError?readableParameterIssues(error.issues):
          error instanceof Error&&/[一-鿿]/.test(error.message)?error.message:"画布写入未完成";
        throw new CanvasWriteError({code:"canvas_write_rejected",message_zh:message+"。本次未写入任何元素。",revision:loaded.revision,...beforeReceipt,rejected:rejected.length?rejected:["本次画布提交"],fix_hint:"保留当前 revision 和会话；按错误字段修正后再提交。"});
      }
}

export const designActions = {
  getMusicAnalysis:defineAction({
    description:"按参考音乐标识读取 librosa 候选拍点和声音起点。时间以片段起点的毫秒计。",
    request:z.object({key:musicKey}),response:musicAnalysisSchema,
    async handler(ctx,args){return readMusicAnalysis(ctx.paths.data,args.key);},
  }),
  getDesignScriptComparison: defineAction({
    readOnly: true,
    description: "按段落对照设计空间保留的文案与最新项目文案。定位不唯一时返回供用户选择的段落。",
    request: getProjectArgs.extend({segment_id:designId.optional(), selected:z.object({version:projectId,start:z.number().int().nonnegative()}).optional()}),
    response: z.object({old_version:z.number().nullable(),version:z.number(),design_text:z.string(),old_excerpt:z.string().nullable(),
      choices:z.array(z.object({start:z.number(),title:z.string()})),
      paragraph:z.object({start:z.number(),text:z.string(),can_adopt:z.boolean()}).nullable(),suggested:z.boolean()}),
    async handler(ctx,args) {
      const {state}=await readDesignLatest(ctx,args.project_id);
      const segment=state.segments.find(part=>part.id===args.segment_id);
      if (args.segment_id && segment?.source.kind !== "script") throw new Error("此段落没有项目文案来源");
      const versionTable=schema.projectVersions;
      const old_version=segment ? Number(segment.source.revision) : null;
      const [current,old]=await Promise.all([
        db(ctx).select().from(versionTable).where(eq(versionTable.projectId,args.project_id)).orderBy(desc(versionTable.versionNo)).limit(1).get(),
        old_version === null ? undefined : db(ctx).select().from(versionTable).where(and(eq(versionTable.projectId,args.project_id),eq(versionTable.versionNo,old_version))).get(),
      ]);
      if (!current) throw new Error("项目没有已保存的文案");
      if (args.selected && args.selected.version!==current.versionNo) throw new Error("文案已有新版本，请重新对照");
      const paragraphs=scriptParagraphs(current.script);
      const applied=appliedScriptParagraphs(state,args.project_id,current.versionNo,paragraphs);
      const choices=segment ? paragraphs : paragraphs.filter(part=>!applied.has(part.start));
      const oldExcerpt=old && segment ? old.script.slice(segment.source.start,segment.source.end).trim() : null;
      let inferred: ScriptParagraph | undefined;
      if (!args.selected && old && segment) {
        const earlier=scriptParagraphs(old.script);
        const oldPart=earlier.find(part=>{
          const range=scriptParagraphSource(part);
          return range.start===segment.source.start && range.end===segment.source.end;
        });
        if (oldPart) {
          const exact=paragraphs.filter(part=>normalizeScript(part.text).trim()===normalizeScript(oldPart.text).trim());
          const oldCopies=earlier.filter(part=>normalizeScript(part.text).trim()===normalizeScript(oldPart.text).trim()).length;
          if (exact.length===1 && oldCopies===1) inferred=exact[0];
          else {
            const rewrite=diffServerScriptParagraphs(earlier,paragraphs).find(mark=>mark.source?.start===oldPart.start);
            if (rewrite) inferred=paragraphs.find(part=>part.start===rewrite.start);
          }
        }
      }
      const chosen=args.selected ? choices.find(part=>part.start===args.selected!.start) : inferred;
      if (args.selected && !chosen) throw new Error("所选段落不在可采用的文案中");
      const range=chosen && scriptParagraphSource(chosen);
      const alreadyUsed=!!(segment && chosen && range && old_version===current.versionNo &&
        range.start===segment.source.start && range.end===segment.source.end &&
        normalizeScript(segment.text).trim()===normalizeScript(chosen.text).trim());
      return {old_version,version:current.versionNo,design_text:segment?.text ?? "",old_excerpt:oldExcerpt,
        choices:choices.map(({start,title},index)=>({start,title:`${index+1}. ${title}`})),
        paragraph:chosen ? {start:chosen.start,text:chosen.text.trim(),can_adopt:chosen.text.trim().length<=15000 && !alreadyUsed} : null,
        suggested:!!chosen&&!args.selected};
    },
  }),

  getDesignSpace: defineAction({
    readOnly: true,
    description: "读取项目的设计空间、依赖指纹、状态灯、场景和候选。",
    request: getProjectArgs, response: designViewSchema,
    async handler(ctx, args) {
      const [latest, sources] = await Promise.all([readDesignLatest(ctx, args.project_id), readSources(ctx, args.project_id)]);
      return view(args.project_id, latest.revision, latest.state, sources);
    },
  }),
  listSketches: defineAction({
    readOnly: true,
    description:"列出当前画布草图、标题和可渲染状态。将 render_args 原样传给 queueSketchRender 可冻结该版本。",
    request:getProjectArgs,
    response:z.object({items:z.array(z.object({
      sketch_id:designId,design_revision:projectId,title:z.string(),keyframes:z.number(),renderable:z.boolean(),
      render_args:getProjectArgs.extend({sketch_id:designId,design_revision:projectId}).optional(),
    })),hint:z.string().optional()}),
    async handler(ctx,{project_id}){
      if(!db(ctx).select({id:schema.projects.id}).from(schema.projects).where(eq(schema.projects.id,project_id)).get())
        throw Error("项目不存在");
      const {state}=await readDesignLatest(ctx,project_id);
      const items=(state.sketches??[]).map(({id:sketch_id,revision:design_revision,sketch})=>{
        const renderable=sketch.keyframes.some(frame=>frame.shapes.length>0);
        return {sketch_id,design_revision,title:sketch.title,keyframes:sketch.keyframes.length,renderable,
          ...(renderable&&{render_args:{project_id,sketch_id,design_revision}})};
      });
      return {items,...(!items.length&&{hint:"请在设计画布添加元素并保存草图，再读取版本。"})};
    },
  }),
  getDesignPaperRevision: defineAction({
    readOnly: true,
    description:"只读打开项目内指定版本的设计稿，不会返回较新的版本。可按批注的 design_paper 引用读取。",
    request:getProjectArgs.extend(designPaperRevisionSchema.shape),
    response:designPaperRevisionSchema.extend({sketch:sketchDocumentSchema}),
    async handler(ctx,args) { return readDesignSketch(ctx,args.project_id,args.sketch_id,args.design_revision); },
  }),
  listDesignSources: defineAction({
    readOnly: true,
    description: "列出项目已有执行批次中的候选预览与原审片批注，供设计空间引用。",
    request: getProjectArgs.extend({ run_id: projectId.optional() }),
    response: z.object({ assets: z.array(mediaRef.extend({ label: z.string() })),
      annotations: z.array(z.object({ id: z.number(), run_id: z.number(), req_version: z.number(), title: z.string() })) }),
    async handler(ctx, args) {
      const database = db(ctx);
      const [runs, annotations] = await Promise.all([
        database.select().from(schema.runs).where(and(eq(schema.runs.projectId, args.project_id), args.run_id ? eq(schema.runs.id, args.run_id) : undefined)).orderBy(desc(schema.runs.id)).limit(20),
        database.select().from(schema.annotations).where(and(eq(schema.annotations.projectId, args.project_id), args.run_id ? eq(schema.annotations.runId, args.run_id) : undefined)).orderBy(desc(schema.annotations.id)).limit(40),
      ]);
      const assets = runs.flatMap(run => readableBatches(run.batchesJson).reverse().flatMap(batch => batch.outputs.filter(asset => isFilePreview(asset.ref))
        .map(asset => ({ ...asset, run_id: run.id, batch_id: batch.id })))).slice(0, 80);
      return { assets, annotations: annotations.map(note => ({ id: note.id, run_id: note.runId, req_version: note.reqVersion, title: note.text.slice(0, 150) })) };
    },
  }),
  applyDesignSpace: defineAction({
    description: "追加一次连续设计修订，包含段落、关键帧草图、候选、确认、例外、关系、跨镜头可复用表演资产（performance_plan）或迁移。需要当前修订号，AI 可拟方案、提出软规则，或在已指定草图调用 sketch_draw 逐步修改。",
    request: designSpaceApplyRequest,
    response: designViewSchema,
    handler:(ctx,args)=>applyDesignSpaceEdit(ctx,args),
  }),
  listDesignRevisions: defineAction({
    readOnly: true,
    description: "列出历史设计修订和段落迁移映射。",
    request: getProjectArgs.extend({ before: z.number().int().positive().optional() }),
    response: z.object({ revisions: z.array(revisionEvent.extend({ revision: z.number(), at: z.string() })) }),
    async handler(ctx, args) {
      const rows = await db(ctx).select({ revision: schema.designRevisions.revision, at: schema.designRevisions.at, event: schema.designRevisions.eventJson })
        .from(schema.designRevisions).where(eq(schema.designRevisions.projectId, args.project_id)).orderBy(desc(schema.designRevisions.revision));
      return { revisions: rows.filter(row => !args.before || row.revision < args.before).slice(0, 50).map(row => ({ ...revisionEvent.parse(JSON.parse(row.event)), revision: row.revision, at: row.at })) };
    },
  }),
  getDesignCandidateContext: defineAction({
    readOnly: true,
    description: "按指定段落构建 AI 候选输入，返回依赖未变的既有候选，便于在调用模型或渲染前复用。只读。",
    request: getProjectArgs.extend({ segment_id: designId, keys: z.array(propertyKey).max(6).optional(), neighbors: z.boolean().default(true) }),
    response: z.object({ fingerprint: z.string(), json: z.string(),
      reusable: z.array(z.object({ id: designId, revision: z.number(), title: z.string() })) }),
    async handler(ctx, args) {
      const [{ state, revision }, sources] = await Promise.all([readDesignLatest(ctx, args.project_id), readSources(ctx, args.project_id)]);
      markMissingSources(state, sources);
      const index = designIndex(state);
      const target = index.segments.get(args.segment_id);
      if (!target) throw new Error("段落未建立或已归档");
      const { segment, index: position } = target;
      const candidate = { id: segment.id, revision: 1, title: segment.title, description: segment.text, author: "ai" as const,
        at: "1970-01-01T00:00:00.000Z", source_fingerprint: "", features: featureMap.parse({}), keys: args.keys ?? [...propertyKey.options],
        neighbors: args.neighbors, preview: null, annotation: null };
      const basis = designBasis(state, segment, candidate, index, sources.external);
      const brief = (part: typeof segment | undefined) => part ? { id: part.id, title: part.title, selected: part.selected, description: optionFor(part)?.description } : null;
      const relations = (index.edges.get(segment.id) ?? []).map(edge => ({ ...edge, target: brief(index.segments.get(edge.to)?.segment) }));
      const fingerprint = designHash(basis);
      const reusable = segment.candidates.filter(option => {
        if (option.neighbors !== args.neighbors || args.keys?.some(key => !option.keys.includes(key) && !option.features[key])) return false;
        return option.source_fingerprint === designHash(designBasis(state, segment, option, index, sources.external));
      }).map(({ id, revision, title }) => ({ id, revision, title }));
      return { fingerprint, reusable, json: JSON.stringify({ project_id: args.project_id, revision, fingerprint, reusable,
        segment: { id: segment.id, text: segment.text, title: segment.title, source: segment.source,
          ...(segment.music_reference ? {music_reference:musicSummary(segment.music_reference,sources.fps)} : {}),
          ...(segment.effect_tuning ? {effect_tuning:segment.effect_tuning} : {}),
          ...(segment.motion_reference ? {motion_reference:motionSummary(segment.motion_reference)} : {}) },
        rules: activeRules(state, segment, candidate), overrides: segment.overrides, previous: args.neighbors ? brief(state.segments[position - 1]) : null,
        next: args.neighbors ? brief(state.segments[position + 1]) : null, relations, basis }, null, 2) };
    },
  }),
  getDesignContracts: defineAction({
    readOnly: true,
    description: "导出当前有效的用户设计契约。过期确认保留在修订历史中。",
    request: getProjectArgs, response: z.object({ json: z.string() }),
    async handler(ctx, args) { return { json: JSON.stringify({ schema_version: 1, project_id: args.project_id, contracts: await readDesignContracts(ctx, args.project_id) }, null, 2) }; },
  }),
};
