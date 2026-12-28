import { referenceCheckPrefix, referenceObservationsSchema } from "../../../shared/reference-measurement";
import { bindReferenceReceipts } from "./lib/reference-receipts";
import {bindPerformanceEvidence,performanceCheck} from "./lib/performance-evidence";
import { requireReviewedProbes } from "./lib/shot-technical-plan";
import { capabilityEvidenceInputs } from "../../../shared/capability-match";
import { bindCapabilityEvidence } from "./lib/capability-evidence";
import { prepareStoryboard, insertStoryboard } from "./storyboard";
import { frozenRegion, measureRegion, regionCheck, singleMovie } from "./lib/fixed-region";
import {revisionScope,revisionScopeSchema,revisionDependencies} from "./lib/revision-scope";
import { requireRunAcceptance } from "./lib/run-acceptance";
import { frozenChecks, requireSelfCheck } from "./lib/self-check";
import { assemblySidecarRef, assemblyVideoRef, sceneAssemblySchema } from "../../../shared/scene-assembly.mjs";
import { assertIndependentSceneExport, sceneExportRanges } from "../../../shared/scene-export.mjs";
import { checkBeatCoverage, narrationBeatsSchema } from "../../../shared/review-beats";
import { isVideoOutput, probeStreams } from "../../../runtime/lib/video-output.mjs";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { contactAudioReceiptSchema } from "../../../shared/contact-audio";
import { contactAudioReview } from "../../../shared/contact-audio.mjs";
// 由 server/src/actions.ts 原样迁出（拆分第 5 组，2026-11-22），逻辑未改。
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { and, asc, eq, inArray } from "drizzle-orm";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import { audioAnchorSchema, audioTimelineMatchesOutputs, findAudioClip, reviewAudioSchema } from "../../../shared/review-audio";
import { audioSyncMatchesOutputs, audioSyncSchema } from "../../../shared/audio-sync";
import { parseRunSteps, runWorkflow } from "../../../shared/execution";
import { addressFrame, coverSpan, locateWholeFrame, parseTimeline, type Timeline } from "../../../shared/review-timeline";
import { mediaFormat } from "../../../shared/media";
import { probeMotionVideo } from "../motion-analysis";
import * as schema from "../schema";
import { audited, truncVal } from "./lib/audit";
import { okResponse } from "./lib/parse";
import { annotationBlocking, annotationOut, annotationOutSchema, annotationStaleHandled, batchChecksSchema, getRunRow, parseRunBatches, parseRunCheckResults, responseVersions, runIntent, type RunBatch, runBatchSchema, runOutputSchema, visualAnchorSchema, storedRunBatch, verifyBatchCheckRefs } from "./lib/run";
import { loadRecord, nextTimestamp, saveRecord } from "./run-mode";
import { discussionSchema, readRevisionDiscussions } from "./lib/revision-discussion";
import { reviewCaseActions } from "./review-cases";
import { promoteClaimedRun, statusTransitionSchema } from "./runs/shared";

export const revisionSourceSchema = z.object({
  annotation_id: z.number().int().positive(),
  batch_id: z.string().nullable(),
  output: runOutputSchema.nullable(),
  status: z.enum(["ready", "missing_batch", "missing_output", "missing_file", "not_local"]),
  message: z.string(),
});

export const revisionTargetSchema = z.union([
  z.object({kind:z.literal("audio"), anchor:audioAnchorSchema, clip:z.object({
    track_label:z.string(), label:z.string(), start_frame:z.number(), end_frame:z.number(), preview_ref:z.string().optional(),
  }).optional()}),
  z.object({ kind: z.literal("geometry"), anchor: visualAnchorSchema }),
  z.object({ kind: z.literal("frame"), frame: z.number().int().nonnegative(), media_time: z.number().nonnegative() }),
]);
export function revisionTarget(annotation: z.infer<typeof annotationOutSchema>, source: z.infer<typeof revisionSourceSchema> | null,
  batch: RunBatch | undefined, timeline: Timeline, measuredEnd = 0): z.infer<typeof revisionTargetSchema> | null {
  if (!source?.output || !batch) return null;
  if (annotation.audio_anchor) {
    const picked=findAudioClip(batch.audio_timeline,annotation.audio_anchor);
    return {kind:"audio",anchor:annotation.audio_anchor,
      ...(picked ? {clip:{track_label:picked.track.label,label:picked.clip.label,start_frame:picked.clip.start_frame,
        end_frame:picked.clip.end_frame,preview_ref:picked.clip.preview_ref}} : {})};
  }
  if (annotation.anchor) return { kind:"geometry", anchor:annotation.anchor };
  return locateWholeFrame(annotation.address, timeline, batch, measuredEnd);
}

async function originalFile(ctx: Ctx, ref: string): Promise<{ status: "ready"; path: string } | { status: "missing_file" | "not_local" }> {
  const mounts = { deliverables: ctx.paths.deliverables, "viz3d-run": resolve(ctx.paths.library, "试跑证据"),
    guides: resolve(ctx.paths.library, "guides"), "design-systems": resolve(ctx.paths.library, "design-systems"),
    architecture: resolve(ctx.paths.root, "handover/architecture"), handover: resolve(ctx.paths.root, "handover"),
    research: resolve(ctx.paths.library, "研读笔记") };
  const [mount, ...parts] = ref.replace(/^\//, "").split("/");
  if (!mount || !Object.hasOwn(mounts, mount) || !parts.length || parts.some(part => !part || part === "." || part === ".." || /[\\?#:%]/.test(part))) return { status: "not_local" };
  try {
    const root = await realpath(mounts[mount as keyof typeof mounts]);
    const path = await realpath(resolve(root, ...parts));
    const rel = relative(root, path);
    if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) return { status: "not_local" };
    const file = await stat(path);
    return file.isFile() && file.size > 0 ? { status: "ready", path } : { status: "missing_file" };
  } catch { return { status: "missing_file" }; }
}

export async function sketchVideoFrames(ctx: Ctx, batch: RunBatch, ref: string, fps: number) {
  if ((!batch.full_timeline && batch.covers.length) || mediaFormat(ref)?.kind !== "video") return 0;
  const file = await originalFile(ctx, ref);
  if (file.status !== "ready") return 0;
  const video = await probeMotionVideo(ctx.paths.root, file.path).catch(() => null);
  return video ? Math.ceil(video.duration * fps) : 0;
}

export async function revisionSource(ctx: Ctx, batches: RunBatch[], annotation: z.infer<typeof annotationOutSchema>): Promise<z.infer<typeof revisionSourceSchema>> {
  const batch = batches.find(b => b.id === annotation.batch_id);
  const base = { annotation_id: annotation.id, batch_id: annotation.batch_id };
  if (!batch) return { ...base, output: null, status: "missing_batch", message: "未定位到批注的原始批次，请指定底稿" };
  const ref=annotation.audio_anchor?.output_ref ?? annotation.anchor?.output_ref;
  const outputs = batch.outputs.filter(o => ref
    ? o.ref === ref
    : !!annotation.output_label && o.label === annotation.output_label);
  const output = outputs.length === 1 ? outputs[0] : null;
  if (!output) return { ...base, output: null, status: "missing_output", message: "原批次未提供唯一的批注产物，请明确指定" };
  const { status } = await originalFile(ctx, output.ref);
  return { ...base, output, status, message: status === "ready" ? "" :
    status === "missing_file" ? "批注原件不在本机或为空，请恢复后再返工" : "批注原件不在可核验的本地交付路径，请提供原件" };
}

async function fileDigest(path:string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function readBatchAssembly(ctx:Ctx, row: Awaited<ReturnType<typeof getRunRow>>, outputs:RunBatch["outputs"], batches:RunBatch[]) {
  const results: z.infer<typeof sceneAssemblySchema>[] = [];

  const verifiedOutputs = new Set<string>();
  for (const output of outputs) {
    if (!assemblyVideoRef.safeParse(output.ref).success || verifiedOutputs.has(output.ref)) continue;
    verifiedOutputs.add(output.ref);
    const sidecar=await originalFile(ctx,assemblySidecarRef(output.ref));
    if (sidecar.status !== "ready") continue;
    if ((await stat(sidecar.path)).size>2_000_000) throw new Error("组装凭据超过大小限制");
    const assembly=sceneAssemblySchema.parse(JSON.parse(await readFile(sidecar.path,"utf8")));
    if (assembly.run_id!==row.id || assembly.output.ref!==output.ref ||
        assembly.pack_sha256!==createHash("sha256").update(row.taskPackJson).digest("hex"))
      throw new Error("组装凭据不属于本执行单冻结的成片");
    const parsed = JSON.parse(row.taskPackJson);
    const packScenes=parsed.scenes ?? [];
    assertIndependentSceneExport(packScenes);
    const expected=sceneExportRanges(packScenes,parsed.fps ?? 30,assembly.fps);
    if (expected.length!==assembly.shots.length || expected.some((scene:{scene_id:string},i:number)=>scene.scene_id!==assembly.shots[i]?.scene_id))
      throw new Error("组装凭据的镜头顺序不符合冻结规划");
    if (assembly.base) {
      const origin=assembly.base;
      const source=batches.find(batch=>batch.id===origin.batch_id)?.scene_assemblies?.find(item=>item.output.ref===origin.ref && item.output.sha256===origin.sha256);
      if (!source || source.run_id!==row.id || source.pack_sha256!==assembly.pack_sha256 || source.fps!==assembly.fps ||
          source.shots.length!==assembly.shots.length || assembly.shots.some((shot,i)=>shot.scene_id!==source.shots[i]?.scene_id ||
            shot.reused!==(shot.sha256===source.shots[i]?.sha256))) throw new Error("局部重拼凭据与底稿记录不一致");
    }
    for(const shot of assembly.shots){
      if(!shot.source_batch_id)continue;
      const source=batches.find(batch=>batch.id===shot.source_batch_id);
      if(!source||source.full_timeline||source.covers.length!==1||source.covers[0]!==shot.scene_id||source.outputs.filter(o=>/\.(mp4|mov|webm|mkv|avi|m4v|ogv)$/i.test(o.ref)).length!==1||
          !source.outputs.some(item=>item.ref===shot.ref))
        throw new Error("组装镜头不属于指定单镜批次："+shot.scene_id);
      const original=await originalFile(ctx,shot.ref);
      if(original.status!=="ready"||await fileDigest(original.path)!==shot.sha256)
        throw new Error("组装镜头原件与凭据不一致："+shot.scene_id);
    }
    const movie=await originalFile(ctx,output.ref);
    if (movie.status!=="ready" || await fileDigest(movie.path)!==assembly.output.sha256)
      throw new Error("组装成片内容与凭据不一致");
    results.push(assembly);
    if (results.length>16) throw new Error("单批最多登记 16 份组装成片");
  }
  return results;
}

export const batchActions = {
  addRunBatch: defineAction({
    description:
      "给一张执行单追加一个分批交付批次：AI 做完一部分就交付一批（产物清单 + 覆盖地址 + 说明），人不必等整单完成。只能在 claimed/running 状态追加（pending 未领取、done/failed 终态拒绝）。responds_to 列出的批注必须属于本执行单（跨单/不存在点名拒绝），其中 open 的自动转 addressed 并记 addressedAt。",
    request: z.object({
      run_id: z.number().int().positive(),
      note: z.string().default(""),
      outputs: z.array(z.object({ label: z.string({error:"outputs 每项必须包含 label（给人看的名称）"}).describe("产物名称，必填"), ref: z.string({error:"outputs 每项必须包含 ref（产物路径）"}).describe("产物引用，必填") })),
      covers: z.array(z.string()).default([]),
      responds_to: z.array(z.number().int().positive()).default([]),
      response_versions: z.record(z.string(), z.number().int().positive()).default({}),
      response_discussion_heads: z.record(z.string(), z.number().int().nonnegative()).optional(),
      full_timeline: z.literal(true).optional(),
      checks: batchChecksSchema.optional(),
      reference_observations: referenceObservationsSchema.optional(),
      capability_evidence: capabilityEvidenceInputs.optional(),
      narration_beats: narrationBeatsSchema.optional(),
      contact_audio: contactAudioReceiptSchema.optional(),
      audio_sync: audioSyncSchema.optional(),
      audio_timeline:reviewAudioSchema.optional(),
      expected_previous_batch_id: z.string().min(1).nullable().optional(),
    }),
    response: z.object({ batch_id: z.string(), batch_count: z.number(), status_transition: statusTransitionSchema }),
    async handler(ctx, args) {
      let runTitle = "";
      return audited(
        ctx,
        {
          module: "run",
          action: "追加交付批次",
          targetType: "run",
          targetId: args.run_id,
        },
        async () => {
          const outputs = args.outputs
            .map((o) => ({ label: o.label.trim(), ref: o.ref.trim() }))
            .filter((o) => o.label || o.ref);
          for (let i = 0; i < outputs.length; i++) {
            const o = outputs[i];
            if (o && (!o.label || !o.ref)) {
              throw new Error(
                `批次产物第 ${i + 1} 项不完整：label 与 ref 都必须填写（名称=${o.label || "（空）"}、引用=${o.ref || "（空）"}）`,
              );
            }
          }
          if (outputs.length === 0) {
            throw new Error("追加批次必须至少带一项产物 outputs（分批交付要交得出东西）");
          }
          if(args.checks?.some(c=>c.check.startsWith(referenceCheckPrefix))) throw Error("参考实测结论由工作台计算，请提交取样数据");
          if (args.checks) verifyBatchCheckRefs(args.checks, outputs);
          let row = await getRunRow(ctx, args.run_id);
          runTitle = row.title;
          let status_transition: "claimed -> running" | undefined;
          if (row.status === "claimed") {
            const promoted = await promoteClaimedRun(ctx, row);
            row = promoted.row;
            status_transition = promoted.status_transition;
          }
          if (row.status !== "claimed" && row.status !== "running") {
            throw new Error(
              `执行单当前状态是「${row.status}」，只有已领取/执行中的执行单可以追加批次（待领取请先领取，终态执行单的批次只读为历史、新一轮请开新执行单）`,
            );
          }
          const db = ctx.db<typeof schema>();
          // respondsTo 校验：必须全部属于本执行单
          const respondsTo = [...new Set(args.responds_to)];
          let addressedIds: number[] = [];
          // 每条被回应批注当时的要求版本：转 addressed 时逐条盖 handled_req_version
          const addressedVersions = new Map<number, number>();
          if (respondsTo.length > 0) {
            const anns = await db
              .select()
              .from(schema.annotations)
              .where(inArray(schema.annotations.id, respondsTo));
            const byId = new Map(anns.map((a) => [a.id, a]));
            const bad = respondsTo.filter((id) => {
              const a = byId.get(id);
              return !a || a.runId !== args.run_id;
            });
            if (bad.length > 0) {
              throw new Error(
                `批次 respondsTo 含不属于本执行单的批注 id：${bad.map((id) => `#${id}`).join("、")}（不存在或属于其他执行单），已拒绝追加`,
              );
            }
            for (const annotation of anns) {
              const version = args.response_versions[String(annotation.id)];
              if (version !== annotation.reqVersion) {
                throw new Error(`回应批注 #${annotation.id} 必须携带当前要求版本 response_versions（当前 v${annotation.reqVersion}，提交 ${version === undefined ? "未提供" : `v${version}`}），请重读要求后再交付`);
              }
            }
            if (args.response_discussion_heads) {
              const entries = Object.entries(args.response_discussion_heads);
              if (entries.some(([id]) => !respondsTo.includes(Number(id)))) throw new Error("讨论版本不属于本次回应");
              const discussion = await readRevisionDiscussions(ctx, anns.filter(a => Object.hasOwn(args.response_discussion_heads!, String(a.id)))
                .map(a => ({id:a.id, req_version:a.reqVersion})));
              for (const [id, head] of entries) if (discussion[id]?.head !== head)
                throw new Error(`批注 #${id} 有新的跟进：请重读并重新准备返工`);
            }
            addressedIds = anns
              .filter((a) => a.status === "open" || a.handledReqVersion < a.reqVersion)
              .map((a) => a.id);
            for (const a of anns) {
              if (a.status === "open" || a.handledReqVersion < a.reqVersion) addressedVersions.set(a.id, a.reqVersion);
            }
          }
          const batches = parseRunBatches(row.batchesJson);
          if (args.expected_previous_batch_id !== undefined && (batches.at(-1)?.id ?? null) !== args.expected_previous_batch_id) throw new Error("已有新批次，请以最新交付重新核对返工范围");
          const assemblies = await readBatchAssembly(ctx,row,outputs,batches);
          const assemblyCoversFull = assemblies.length > 0 &&
            outputs.every(out=>mediaFormat(out.ref)?.kind!=="video" || assemblies.some(item=>item.output.ref===out.ref));
          const hasSelfChecks=Boolean(frozenChecks(row.taskPackJson));
          const hasVideo=outputs.some(out=>mediaFormat(out.ref)?.kind==="video");
          const region = frozenRegion(row.taskPackJson);
          const checkVideo = (hasSelfChecks && hasVideo) || (region && outputs.some(o => isVideoOutput(o.ref)));
          const coversFrozen=checkVideo&&(!args.covers.length ||
            parseTimeline(row.taskPackJson).scenes.every(scene=>args.covers.some(item=>item.trim()===scene.id)));
          const fullTimeline = args.full_timeline || assemblyCoversFull || coversFrozen || undefined;
          if(hasVideo)await requireReviewedProbes(ctx,row,args.covers.map(c=>c.trim()),!!fullTimeline);
          const selfChecks: NonNullable<typeof args.checks> = [];
          if (args.checks?.some(item=>item.check.startsWith("自检 · ")) && hasSelfChecks)
            throw Error("自检结果由工作台从实测回执生成");
          if (fullTimeline && hasSelfChecks) {
            const videos=outputs.filter(out=>mediaFormat(out.ref)?.kind==="video");
            if(videos.length!==1)throw Error("自检整片批次必须有唯一视频");
            const measured=await requireSelfCheck(ctx,args.run_id,row.taskPackJson,videos[0]!.ref);
            if(!measured)throw Error("缺少自检回执");
            if((args.checks?.length??0)+measured.findings.length>50)throw Error("批次检查总数上限为 50，请减少其他检查");
            outputs.push({label:"调试自检回执",ref:measured.evidence});
            for(const item of measured.findings)selfChecks.push({check:"自检 · "+item.id,result:"pass",
              note:"已绑定当前成片 SHA-256，实测详情见自检回执",evidence:measured.evidence});
          }
          if (region && args.checks?.some(item => item.check === regionCheck))
            throw Error("固定区域结果只能由工作台实测");
          if (region && fullTimeline) {
            if ((args.checks?.length ?? 0) + selfChecks.length >= 50) throw Error("批次检查总数上限为 50");
            const ref = singleMovie(outputs);
            const movie = await originalFile(ctx, ref);
            if (movie.status !== "ready") throw Error("找不到用于固定区域检查的视频原件");
            selfChecks.push(await measureRegion(movie.path, ref, region));
          }
          if (batches.some(batch => batch.narration_beats && outputs.some(output => output.ref === batch.narration_beats!.ref)))
            throw new Error("声画复查的旧成片必须保留，新版本请使用新视频路径");
          const narration = args.narration_beats;
          if (narration) {
            if (outputs.filter(output => output.ref === narration.ref).length !== 1 ||
                batches.some(batch => batch.outputs.some(output => output.ref === narration.ref)))
              throw new Error("声画节拍须绑定本批唯一的新成片");
            const file = await originalFile(ctx, narration.ref);
            if (file.status !== "ready") throw new Error("找不到声画节拍对应的成片");
            const probe = await probeStreams(file.path);
            const video = probe.streams?.find((stream: { codec_type: string }) => stream.codec_type === "video");
            const audio = probe.streams?.find((stream: { codec_type: string }) => stream.codec_type === "audio");
            const audioStart = Number(audio?.start_time ?? 0);
            const audioDuration = Number(audio?.duration);
            checkBeatCoverage(narration, parseTimeline(row.taskPackJson), {covers: args.covers, full_timeline: fullTimeline}, {
              hasAudio: !!audio,
              duration: Number(video?.duration),
              videoStart: Number(video?.start_time ?? 0),
              audioStart,
              audioEnd: audioStart + audioDuration,
            });
            if (await fileDigest(file.path) !== narration.sha256) throw new Error("成片内容已变，声画节拍须重新量取");
            const latest = await getRunRow(ctx, row.id);
            if (latest.batchesJson !== row.batchesJson || latest.status !== row.status)
              throw new Error("交付期间已有新批次，请刷新后重试");
          }
          const audioReceipts = assemblies.flatMap(item => item.contact_audio ? [item.contact_audio] : []);
          if (audioReceipts.length>1) throw new Error("带动作音效的重拼成片请分批交付");
          const inheritedAudio = audioReceipts[0];
          const contactAudio= args.contact_audio ?? inheritedAudio;
          const timingSignature = (t: NonNullable<RunBatch["contact_audio"]>["timings"]) =>
            JSON.stringify(t.map(x => [x.goal_key, x.timing_key]).sort());
          if (args.contact_audio && inheritedAudio && (args.contact_audio.ref!==inheritedAudio.ref || args.contact_audio.sha256!==inheritedAudio.sha256 ||
              timingSignature(args.contact_audio.timings)!==timingSignature(inheritedAudio.timings)))
            throw new Error("提交的音效凭据与拼接沿用的原音轨不一致");
          if (contactAudio) {
            const receipt = contactAudio;
            if (outputs.filter(output => output.ref === receipt.ref).length !== 1)
              throw new Error("动作音效落点凭据必须对应本批次唯一的视频");
            if (contactAudioReview(parseRunSteps(row.stepsJson), receipt).state !== "current")
              throw new Error("音效落点凭据与当前已完成的音效交付不一致");
            if (batches.some(batch => batch.contact_audio?.sha256 === receipt.sha256 &&
                timingSignature(batch.contact_audio.timings) !== timingSignature(receipt.timings)))
              throw new Error("同一份视频字节不能改签成不同动作落点的音轨");
            const file = await originalFile(ctx, receipt.ref);
            if (file.status !== "ready") throw new Error("找不到动作音效凭据对应的本地视频");
            if (await fileDigest(file.path) !== receipt.sha256) throw new Error("动作音效凭据对应的视频内容已变");
            const latest = await getRunRow(ctx, row.id);
            if (latest.stepsJson !== row.stepsJson || latest.batchesJson !== row.batchesJson || latest.status !== row.status)
              throw new Error("交付期间动作音效或批次已更新，请重新核对后提交");
          }
          if (args.audio_sync) {
            if (!audioSyncMatchesOutputs(args.audio_sync,outputs)) throw new Error("声画报告、视频与试听文件必须属于同一交付批次");
            const pack = JSON.parse(row.taskPackJson) as {fps?:number;scenes?:{dur?:number}[]};
            const total = (pack.scenes ?? []).reduce((sum,scene)=>sum+(scene.dur ?? 0),0);
            if (args.audio_sync.fps !== (pack.fps ?? 30) || args.audio_sync.media_start_frame+args.audio_sync.media_frames > total ||
              (fullTimeline && args.audio_sync.media_start_frame !== 0)) {
              throw new Error("声画记录与冻结时间轴的帧率或覆盖范围不一致");
            }
          }
          if (args.audio_timeline) {
            const sound=args.audio_timeline;
            const timeline=parseTimeline(row.taskPackJson);
            const output=outputs.find(output=>output.ref===sound.asset_ref);
            if (!output || !audioTimelineMatchesOutputs(sound,outputs)) throw new Error("音轨、试听文件和视频必须属于同一交付批次");
            const last = sound.media_start_frame+sound.media_frames;
            const coverage={covers:args.covers,full_timeline:fullTimeline};
            const spans=coverage.covers.map(cover=>coverSpan(cover,timeline));
            const ordered = spans.flatMap(span=>span?[span]:[]).sort((a,b)=>a.start-b.start);
            let coveredThrough = ordered[0]?.start ?? 0;
            let contiguous = true;
            for (const span of ordered) {
              if (span.start>coveredThrough || span.start<0 || span.end<=span.start) contiguous=false;
              coveredThrough=Math.max(coveredThrough,span.end);
            }
            const start= !coverage.full_timeline && spans.length && spans.every(Boolean) ? Math.min(...spans.map(span=>span!.start)) : 0;
            const end= !coverage.full_timeline && spans.length && spans.every(Boolean) ? Math.max(...spans.map(span=>span!.end)) : timeline.total;
            if (sound.fps!==timeline.fps || start!==sound.media_start_frame || last>end || (!coverage.full_timeline && (!contiguous || spans.some(span=>!span))))
              throw new Error("音轨元数据与冻结时间轴的帧率或视频覆盖范围不一致");
          }
          let n = batches.length + 1;
          let batchId = `batch-${n}`;
          while (batches.some((b) => b.id === batchId)) {
            n += 1;
            batchId = `batch-${n}`;
          }
          const batch: RunBatch = {
            id: batchId,
            at: new Date().toISOString(),
            note: args.note.trim(),
            outputs,
            covers: args.covers.map((c) => c.trim()).filter(Boolean),
            responds_to: respondsTo,
            response_versions: responseVersions(args.response_versions, respondsTo),
            ...(args.checks || selfChecks.length ? { checks: [...args.checks??[],...selfChecks] } : {}),
            ...(narration ? { narration_beats: narration } : {}),
            ...(assemblies.length ? {scene_assemblies:assemblies} : {}),
            ...(contactAudio ? { contact_audio:contactAudio } : {}),
            ...(args.audio_sync ? { audio_sync: args.audio_sync } : {}),
            ...(args.audio_timeline ? { audio_timeline:args.audio_timeline } : {}),
            ...(fullTimeline ? { full_timeline: true } : {}),
          };
          if(args.checks?.some(c=>c.check===performanceCheck))throw Error("表演状态检查由实际回执生成");
          const cast=await bindPerformanceEvidence(ctx,row,batch);
          if(cast){
            if((batch.checks?.length??0)>=50)throw Error("批次检查总数上限为50");
            batch.performance_evidence=cast;
            batch.checks=[...(batch.checks??[]),{check:performanceCheck,result:cast.mismatches.length?"fail":"pass",
              note:cast.mismatches.length?cast.mismatches.join("、").slice(0,800):"渲染端首末状态、资产摘要与冻结镜头一致；仍需看画面",evidence:cast.receipt_ref}];
          }
          await bindReferenceReceipts(ctx,row,batch,args.reference_observations);
          if(args.capability_evidence?.length) batch.capability_evidence=await bindCapabilityEvidence(ctx,row,batch,args.capability_evidence);
          const now = new Date();
          const board=await prepareStoryboard(ctx,row,outputs,!!fullTimeline);
          db.transaction(tx=>{
            const saved=tx.update(schema.runs).set({
              batchesJson:JSON.stringify([...batches,batch].map(storedRunBatch)),updatedAt:now,
            }).where(and(eq(schema.runs.id,row.id),eq(schema.runs.batchesJson,row.batchesJson),
              eq(schema.runs.status,row.status))).returning({id:schema.runs.id}).get();
            if (!saved) throw new Error("执行单或批次已变化，请刷新后重试");
            insertStoryboard(tx,row.projectId,board);
            for (const aid of addressedIds) {
              tx.update(schema.annotations).set({
                status:"addressed",addressedAt:now,handledReqVersion:addressedVersions.get(aid)??0,
              }).where(eq(schema.annotations.id,aid)).run();
            }
          });
          ctx.invalidateQueries();
          return {
            batch_id: batchId,
            batch_count: batches.length + 1,
            addressedIds,
            outputCount: outputs.length,
            imported: board?.shots.length ?? 0,
            ...(status_transition && { status_transition }),
          };
        },
        (r) => ({
          targetLabel: runTitle,
          detail: `批次 ${r.batch_id}（本单第 ${r.batch_count} 批）：产物 ${r.outputCount} 项${r.imported ? "；已同步场景 "+r.imported+" 个" : ""}${args.note.trim() ? `；说明：${truncVal(args.note.trim())}` : ""}${r.addressedIds.length > 0 ? `；回应批注 ${r.addressedIds.map((id) => `#${id}`).join("、")} 并置为已重渲（addressed）` : ""}`,
        }),
      ).then(({ batch_id, batch_count, status_transition }) => ({ batch_id, batch_count, ...(status_transition && { status_transition }) }));
    },
  }),

  recordBatchChecks: defineAction({
    description: "为已有交付批次补充实测结果和人工审片项，证据必须引用该批次已有产物。参考实测等由工作台生成的结果不能覆盖。",
    request: z.object({ run_id: z.number().int().positive(), batch_id: z.string().min(1), checks: batchChecksSchema }),
    response: okResponse,
    async handler(ctx, args) {
      return audited(ctx, { module: "run", action: "登记批次检查", targetType: "run", targetId: args.run_id }, async () => {
        const row = await getRunRow(ctx, args.run_id);
        const batches = parseRunBatches(row.batchesJson);
        const batch = batches.find(item => item.id === args.batch_id);
        if (!batch || batch.reviewed_at || row.status === "failed" || row.status === "done") throw new Error("请在可审阅的历史未验收批次上登记检查");
        if(args.checks.some(item=>item.check.startsWith(referenceCheckPrefix)))throw Error("参考实测结果由工作台生成，不能覆盖；请提交新版复测");
        if(args.checks.some(item=>item.check===performanceCheck))throw Error("表演状态检查由实际回执生成");
        if(args.checks.some(item=>item.check.startsWith("自检 · "))&&frozenChecks(row.taskPackJson))
          throw Error("自检结果由工作台从实测回执生成");
        if (args.checks.some(item => item.check === regionCheck) && frozenRegion(row.taskPackJson))
          throw Error("固定区域结果只能由工作台实测");
        verifyBatchCheckRefs(args.checks, batch.outputs);
        const merged = new Map((batch.checks ?? []).map(check => [check.check, check]));
        for (const check of args.checks) merged.set(check.check, check);
        batch.checks = batchChecksSchema.parse([...merged.values()]);
        const db = ctx.db<typeof schema>();
        const saved = db.update(schema.runs).set({ batchesJson: JSON.stringify(batches.map(storedRunBatch)), updatedAt: new Date() }).where(and(eq(schema.runs.id, row.id),eq(schema.runs.batchesJson,row.batchesJson),eq(schema.runs.status,row.status))).returning({id:schema.runs.id}).get();
        if(!saved)throw Error("批次已变化，请刷新后提交检查");
        ctx.invalidateQueries();
        return { ok: true as const };
      }, () => ({ detail: `${args.batch_id} · ${args.checks.length} 项检查` }));
    },
  }),

  acceptRunBatch: defineAction({
    description: "由用户明确验收最新交付批次。结单后验收须与结单产物匹配，并在日志中注明补记。仍有在制小目标、未处理批注、未确认回应、失败或缺少必要检查结果时拒绝验收。",
    request: z.object({ run_id: z.number().int().positive(), batch_id: z.string().min(1) }),
    response: okResponse,
    async handler(ctx, args) {
      let detail = args.batch_id;
      return audited(ctx, { module: "run", action: "用户验收批次", targetType: "run", targetId: args.run_id }, async () => {
        const row = await getRunRow(ctx, args.run_id);
        const batches = parseRunBatches(row.batchesJson);
        const batch = batches.at(-1);
        if (!batch || batch.id !== args.batch_id || !["running", "claimed", "done"].includes(row.status)) throw new Error("请刷新并验收最新交付批次");
        const db = ctx.db<typeof schema>();
        const annotations = await db.select().from(schema.annotations).where(eq(schema.annotations.runId, row.id));
        const state = runWorkflow(row.status, parseRunSteps(row.stepsJson), annotations.filter(annotationBlocking).length,
          annotations.filter(item => item.status === "addressed").length, batch, row.failureReason);
        if (annotations.some(item => annotationBlocking(item) || item.status === "addressed") || !["review", "accepted", "completed"].includes(state.phase)) {
          throw new Error("请先完成当前目标并处理或确认批注");
        }
        const steps = parseRunSteps(row.stepsJson);
        if (row.status !== "done" && steps.some(step => step.status !== "completed" && !steps.some(child => child.parent_key === step.key))) throw new Error("仍有小目标未完成");
        await requireRunAcceptance(ctx, row, batch, parseRunCheckResults(row.checkResultsJson));
        if(batch.full_timeline&&frozenChecks(row.taskPackJson)){
          const media=batch.outputs.filter(out=>mediaFormat(out.ref)?.kind==="video");
          if(media.length!==1)throw Error("自检整片批次必须有唯一视频");
          const evidence=batch.checks?.find(check=>check.check==="自检 · K05")?.evidence;
          if(!evidence)throw Error("整片批次缺少自检回执");
          await requireSelfCheck(ctx,row.id,row.taskPackJson,media[0]!.ref,evidence);
        }
        if (!batch.reviewed_at) {
          const late = row.status === "done";
          const now = late && row.finishedAt ? new Date(Math.max(Date.now(), row.finishedAt.getTime() + 1)) : new Date();
          batch.reviewed_at = now.toISOString();
          db.transaction(tx => {
            const current = tx.select().from(schema.runs).where(eq(schema.runs.id, row.id)).get();
            if (!current || current.status !== row.status || current.batchesJson !== row.batchesJson
              || current.outputsJson !== row.outputsJson || current.stepsJson !== row.stepsJson
              || current.taskPackJson !== row.taskPackJson || current.checkResultsJson !== row.checkResultsJson)
              throw new Error("执行单或批次已变化，请刷新后重新验收");
            const notes = tx.select().from(schema.annotations).where(eq(schema.annotations.runId, row.id)).all();
            if (notes.some(note => annotationBlocking(note) || note.status === "addressed"))
              throw new Error("验收期间出现待处理批注，请先复核");
            tx.update(schema.runs).set({ batchesJson: JSON.stringify(batches.map(storedRunBatch)), updatedAt: now })
              .where(eq(schema.runs.id, row.id)).run();
          });
          if (late) detail = `${batch.id} · 结单后补记用户验收 · ${batch.reviewed_at}`;
          ctx.invalidateQueries();
        }
        // 预训练验收后的证据搬运：只机械搬运本批次已有的真实批注原文（直接关联，不复制改写），
        // 不加任何判断；候选归因、对照实验、优势画像、确认新版本等判断性内容留给后续人工/AI
        // 另行调用审查池流程（openReviewCase/recordReviewFinding/resolveReviewCase）完成。
        // 用 pretrain_processed_batches 标记本批次证据已处理过，防止重复搬运；这里独立于上面
        // reviewed_at 的首次设置判断，即使上一次验收设完 reviewed_at 后在这一步意外失败，
        // 下一次验收调用仍会发现标记未打上而补做，不会因为批次已验收就永久丢失这步。
        if (runIntent(row.taskPackJson) === "pretrain") {
          const { record, stored } = await loadRecord(ctx, row);
          if (!record.pretrain_processed_batches.includes(batch.id)) {
            const batchAnnotations = annotations.filter(item => item.batchId === batch.id);
            const keepIds = batchAnnotations.filter(item => item.kind === "keep").map(item => item.id);
            const warnIds = batchAnnotations.filter(item => item.kind === "problem" || item.kind === "change").map(item => item.id);
            const openCase = reviewCaseActions.openReviewCase;
            if (keepIds.length) {
              await openCase.handler(ctx, openCase.request.parse({
                kind: "strength", title: `预训练证据 · 执行单#${row.id} · 批次 ${batch.id} · 保留批注`,
                fingerprint: `pretrain:${row.id}:${batch.id}:strength`, project_id: row.projectId,
                run_ids: [row.id], batch_ids: [batch.id], annotation_ids: keepIds,
              }));
            }
            if (warnIds.length) {
              await openCase.handler(ctx, openCase.request.parse({
                kind: "defect", title: `预训练证据 · 执行单#${row.id} · 批次 ${batch.id} · 问题与修改批注`,
                fingerprint: `pretrain:${row.id}:${batch.id}:defect`, project_id: row.projectId,
                run_ids: [row.id], batch_ids: [batch.id], annotation_ids: warnIds,
              }));
            }
            const previous = record.updated_at;
            record.pretrain_processed_batches = [...record.pretrain_processed_batches, batch.id].slice(-200);
            record.updated_at = nextTimestamp(previous);
            await saveRecord(ctx, record, stored, previous);
          }
        }
        return { ok: true as const };
      }, () => ({ detail }));
    },
  }),

  getRunRevisionPlan: defineAction({
    readOnly: true,
    description: "读取待返工批注的当前要求及全片帧范围。使用冻结场景顺序和批注画面锚点；无锚点时按时刻地址定位。end_frame 为开区间，不包含该帧。",
    request: z.object({ run_id: z.number().int().positive(), annotation_ids: z.array(z.number().int().positive()).min(1).max(100), candidate_ref:z.string().min(1).optional(),
      dependency_changes:z.strictObject({asset_ids:z.array(z.string().min(1).max(80)).max(48).default([]),contact_step_keys:z.array(z.string().min(1).max(64)).max(100).default([])}).optional() }),
    response: z.object({
      run_id: z.number(), project_id: z.number(), fps: z.number(), total_frames: z.number(),
      source_batch: runBatchSchema.nullable(), source_outputs: z.array(revisionSourceSchema), annotations: z.array(annotationOutSchema),
      response_versions: z.record(z.string(), z.number()),
      targets: z.record(z.string(), revisionTargetSchema.nullable()),
      previous_batch_id: z.string().nullable(), candidate_is_published:z.boolean().optional(),
      discussion: z.record(z.string(), discussionSchema),
      scenes: z.array(z.object({ id: z.string(), title: z.string(), start_frame: z.number(), end_frame: z.number(), annotation_ids: z.array(z.number()) })),
      unmapped_annotation_ids: z.array(z.number()),
      revision_scope: revisionScopeSchema,
    }),
    async handler(ctx, args) {
      const run = await getRunRow(ctx, args.run_id);
      if (run.status !== "running" && run.status !== "claimed") throw new Error("可写执行单才可准备返工");
      const snapshot = JSON.parse(run.taskPackJson) as { purpose?: string; fps?: number; scenes?: { id: string; title?: string; dur: number }[] };
      let end = 0;
      const scenes = (snapshot.scenes ?? []).map(scene => {
        const start = end;
        end += Math.max(0, Math.trunc(scene.dur));
        return { id: scene.id, title: scene.title || scene.id, start_frame: start, end_frame: end, annotation_ids: [] as number[] };
      });
      const ids = [...new Set(args.annotation_ids)];
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.annotations)
        .where(and(eq(schema.annotations.runId, args.run_id), inArray(schema.annotations.id, ids))).orderBy(asc(schema.annotations.id));
      if (rows.length !== ids.length || rows.some(row => row.status !== "open" && !annotationStaleHandled(row))) throw new Error("请选择本执行单仍待处理的批注");
      const annotations = rows.map(row => annotationOut(row));
      const batches = parseRunBatches(run.batchesJson);
      const source_outputs = await Promise.all(annotations.map(annotation => revisionSource(ctx, batches, annotation)));
      const fps = snapshot.fps ?? 30;
      const timeline = parseTimeline(run.taskPackJson);
      const frozenEnd = end;
      const measured = new Map<string, Promise<number>>();
      const originalFrameCount = (index: number) => {
        const source = source_outputs[index];
        const batch = batches.find(item => item.id === source?.batch_id);
        if (snapshot.purpose !== "sketch" || !batch || source?.status !== "ready" || !source.output)
          return Promise.resolve(0);
        const ref = source.output.ref;
        const key = JSON.stringify([batch.id, ref]);
        const frames = measured.get(key) ?? sketchVideoFrames(ctx, batch, ref, fps);
        measured.set(key, frames);
        return frames;
      };
      const unmapped = [];
      const targets: Record<string, z.infer<typeof revisionTargetSchema> | null> = {};
      for (const [index, annotation] of annotations.entries()) {
        const source = source_outputs[index]!;
        const batch = batches.find(batch => batch.id === source.batch_id);
        const addressedFrame = (annotation.audio_anchor?.frame ?? annotation.anchor?.frame) ?? addressFrame(annotation.address, timeline) ?? undefined;
        const extended = addressedFrame !== undefined && addressedFrame >= frozenEnd && scenes.length === 1
          ? await originalFrameCount(index) : 0;
        const target = revisionTarget(annotation, source, batch, timeline, extended);
        targets[String(annotation.id)] = target;
        const frame = target?.kind === "frame" ? target.frame : annotation.audio_anchor?.frame ?? annotation.anchor?.frame;
        let scene = frame !== undefined ? scenes.find(item => frame >= item.start_frame && frame < Math.min(item.end_frame, frozenEnd))
          : scenes.filter(item => annotation.address === item.id || annotation.address.startsWith(`${item.id}.`)).sort((a, b) => b.id.length - a.id.length)[0];
        if (scenes.length === 1 && frame !== undefined && frame >= frozenEnd) {
          const count = extended;
          if (frame < count) {
            scene = scenes[0]!;
            scene.end_frame = end = Math.max(end, count);
          }
        }
        if (scene && scene.end_frame > scene.start_frame) scene.annotation_ids.push(annotation.id);
        else unmapped.push(annotation.id);
      }
      const first = source_outputs[0];
      const source = first?.status === "ready" && source_outputs.every(item =>
        item.status === "ready" && item.batch_id === first.batch_id && item.output?.ref === first.output?.ref)
        ? batches.find(batch => batch.id === first.batch_id) : null;
      const shots=snapshot.scenes ?? [];
      const receipt=source?.scene_assemblies?.find(item=>item.output.ref===first?.output?.ref);
      const verifiedPlan=!!receipt && receipt.run_id===run.id &&
        receipt.pack_sha256===createHash("sha256").update(run.taskPackJson).digest("hex") &&
        receipt.shots.length===shots.length && receipt.shots.every((shot,i)=>shot.scene_id===shots[i]?.id);
      const scoped=scenes.filter(scene=>scene.annotation_ids.length);
      const style=(snapshot as {stage_style?:unknown}).stage_style;
      const crossSceneStyle=/跨场|跨镜|换场|换景|前后两景|转场/.test(JSON.stringify(style??{}));
      const ready=!!source && !unmapped.length && snapshot.purpose!=="sketch" &&
        annotations.every(note=>!note.audio_anchor && note.kind!=="keep" && targets[String(note.id)]!=null);
      const dependencies=args.dependency_changes?revisionDependencies(shots,parseRunSteps(run.stepsJson),scoped.map(s=>s.id),args.dependency_changes):undefined;
      const scopePlan=revisionScope(shots,dependencies?.marked??scoped.map(s=>s.id),
        ready&&!dependencies?.dependency_changes.untracked_steps.length,verifiedPlan,crossSceneStyle);
      const revision_scope=dependencies?{...scopePlan,dependency_changes:dependencies.dependency_changes,
        ...(dependencies.dependency_changes.audio_review&&{mode:"review" as const,reason:"触地点变更需核对依赖的音画目标，不可直接沿用旧音轨及成片凭据。"})}:scopePlan;
      return { run_id: run.id, project_id: run.projectId, fps, total_frames: end, revision_scope,
        source_batch: source ? { ...source, audio_timeline:undefined, outputs: [first!.output!] } : null, source_outputs, annotations,
        response_versions: Object.fromEntries(annotations.map(annotation => [String(annotation.id), annotation.req_version])),
        targets, discussion: await readRevisionDiscussions(ctx, annotations), previous_batch_id:batches.at(-1)?.id ?? null,
        ...(args.candidate_ref && {candidate_is_published:batches.some(batch=>batch.outputs.some(output=>
          output.ref.replace(/^\.?\//,"") === args.candidate_ref))}),
        scenes: scoped, unmapped_annotation_ids: unmapped };
    },
  }),
} satisfies ActionsModule;
