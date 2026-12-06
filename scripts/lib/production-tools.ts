import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rmdir, unlink, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import { batchActions } from "../../server/src/actions/batches";
import { lciArtifactSchema } from "../../shared/lci-event.mjs";
import { normalizeScript } from "../../shared/text-review";
import { compareReferenceMeasurements, measureReferenceSamples, referenceMeasurementSchema, referenceObservationsSchema, validateReferenceSamples } from "../../shared/reference-measurement";
import { traceLciTool } from "../lci-trace.mjs";
import { createRevisionMediaInspection, prepareRevision, refPath, sha256, verifyRevision } from "../review-revision.mjs";
import { artifactStat, ffmpegVersion, isVideoOutput, verifyVideoOutput } from "./video-output.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const exec = promisify(execFile);
const id = z.number().int().positive();
const voiceInput = z.object({
  project_id: id,
  version_id: id,
  range: z.object({ start: z.number().int().nonnegative(), end: id }).optional(),
  speed: z.number().min(0.5).max(2).default(1),
});
const prepareInput = z.object({ run_id: id, annotation_id: id });
const publishInput = z.object({
  batch: batchActions.addRunBatch.request,
  reference_observations: referenceObservationsSchema.default([]),
  revision_plans: z.record(z.string().regex(/^\d+$/), z.string()).default({}),
  revision_policy: z.object({ preserve_video_specs: z.boolean(), preserve_audio: z.boolean() }).optional(),
});

type Call = (name: string, args: unknown) => Promise<unknown>;
type ToolContext = { call: Call; endpoint: string };
type Check = NonNullable<z.infer<typeof batchActions.addRunBatch.request>["checks"]>[number];
type Run = { id: number; status: string; task_pack_json?: string; batches: { id: string; outputs: { label: string; ref: string }[] }[] };
type Note = { id: number; kind: string; req_version: number; batch_id: string | null; address: string; output_label: string;
  anchor: { output_ref: string } | null; audio_anchor?:{output_ref:string}; comments: { id:number; kind:string; req_version:number }[] };

async function newDirectory(prefix: string) {
  const base = await realpath(resolve(root, process.env.DIRECTOR_DELIVERABLES_DIR || "deliverables"));
  const directory = await mkdtemp(resolve(base, prefix));
  return { directory, ref: "deliverables/" + basename(directory) };
}

async function writeEvidence(ref: string, data: unknown) {
  await writeFile(await refPath(ref, "new"), JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
}

async function runFor(call: Call, run_id: number) {
  const { runs } = await call("listRuns", { run_id }) as { runs: Run[] };
  const run = runs[0];
  if (!run) throw new Error("找不到执行单");
  return run;
}

function trace(context: ToolContext, run_id: number, tool: string, version: string | null, task_type: string) {
  return traceLciTool(run_id, { tool, version, task_type, environment: process.platform + "-local", timing: "stage" }, context.endpoint);
}

async function artifact(ref: string, path: string) {
  const hash = await sha256(path);
  return { id: randomUUID(), ref, sha256: hash, parents: [] };
}

export async function synthesizeProjectVoice(input: unknown, context: ToolContext) {
  const { project_id, version_id, range, speed } = voiceInput.parse(input);
  const { script, version_no } = await context.call("getProjectVersion", { project_id, version_id }) as { script: string; version_no: number };
  const source = normalizeScript(script);
  if (range && (range.start >= range.end || range.end > source.length)) throw new Error("选段已失效，请重新选择已保存的正文");
  const text = (range ? source.slice(range.start, range.end) : source).trim();
  if (!text || text.length > 12000) throw new Error("请选择 1–12000 字符的已保存文案");
  const { capabilities } = await context.call("listCapabilities", { query: "Piper" }) as { capabilities: { slug: string }[] };
  const piperRegistered = capabilities.some(item => item.slug === "piper-voice");
  const requirement = await readFile(resolve(root, "integrations/piper/requirements.txt"), "utf8");
  const version = requirement.match(/^piper-tts==([0-9.]+)/m)?.[1] ?? null;
  const voiceModel = JSON.parse(await readFile(resolve(root, "integrations/piper/model.json"), "utf8")) as { id: string; display_name: string };
  const voiceName = "Piper " + voiceModel.display_name;
  const job = await newDirectory("piper-voice-");
  const output = job.ref + "/voice.wav";
  const evidence = job.ref + "/voice.json";
  const { id: run_id } = await context.call("createRun", {
    project_id, voice_version_id: version_id, title: (range ? "选段配音" : "文案配音") + " · v" + version_no,
  }) as { id: number };
  const key = "piper-voice";
  const update = (status: string, note: string, proof?: string) => context.call("updateRunStep", {
    run_id, key, status, tool: voiceName, note, ...(proof ? { evidence: proof,
      ...(piperRegistered ? { usage: [{ slug: "piper-voice", kind: "capability" }] } : {}) } : {}),
  });
  await context.call("planRunSteps", { run_id, steps: [{ key, title: "用 " + voiceName + " 配音", tool: voiceName }] });
  await context.call("claimRun", { id: run_id, claimed_by: "导演台" });
  await context.call("startRun", { id: run_id });
  await update("running", "从已保存文案生成普通话配音");
  const scratchRoot = resolve(root, "work");
  await mkdir(scratchRoot, { recursive: true });
  const scratch = await mkdtemp(resolve(scratchRoot, "voice-input-"));
  const file = resolve(scratch, "source.txt");
  const staged = resolve(scratch, "voice.wav");
  const finish = trace(context, run_id, "piper-voice", version, "script-voice");
  let traced = false;
  try {
    await writeFile(file, text, { flag: "wx" });
    await exec(process.execPath, [resolve(root, "scripts/synthesize-voice.mjs"), file, staged, "--speed", String(speed)],
      { windowsHide: true, timeout: 240_000, maxBuffer: 512_000 });
    if (!artifactStat(staged)?.size) throw new Error("配音产物为空");
    const outputPath = await refPath(output, "new");
    await copyFile(staged, outputPath, constants.COPYFILE_EXCL);
    const audio = await artifact(output, outputPath);
    await writeEvidence(evidence, { engine: "Piper", model: voiceModel.id, version, version_id, version_no, range: range ?? null,
      speed, characters: text.length, output: audio.ref, sha256: audio.sha256 });
    await finish("success", { evidence, artifacts: [audio] });
    traced = true;
    await context.call("addRunBatch", { run_id, expected_previous_batch_id: null,
      note: voiceName + "配音，文案 v" + version_no + (range ? " · 选段" : ""),
      outputs: [{ label: "普通话配音", ref: output }, { label: "配音来源与规格", ref: evidence }] });
    await update("completed", "已生成配音 WAV", output);
    return { run_id, version_id, version_no, output, evidence };
  } catch (error) {
    if (!traced) await finish("failed", { error_code: "voice_failed" });
    const detail = error instanceof Error ? (error as Error & { stderr?: string }).stderr?.trim() || error.message : String(error);
    const message = detail.split(/\r?\n/).at(-1)?.slice(0, 600) || "配音未完成";
    await update("failed", message).catch(() => {});
    throw new Error(message + "（执行单 #" + run_id + "）");
  } finally {
    await Promise.all([file, staged].map(path => unlink(path).catch(() => {})));
    await rmdir(scratch).catch(() => {});
  }
}

export async function prepareVideoRevision(input: unknown, context: ToolContext) {
  const { run_id, annotation_id } = prepareInput.parse(input);
  const plan = await prepareRevision(run_id, annotation_id, context.call);
  const folder = await newDirectory("revision-plan-");
  const ref = folder.ref + "/plan.json";
  await writeEvidence(ref, plan);
  return { ref, annotation_id, req_version: plan.req_version, discussion_head:plan.discussion_head, previous_batch_id: plan.previous_batch_id };
}

const frozenReferenceSchema = z.object({
  id: z.string().uuid(), segment_id: z.string(), scope: z.string(),
  reference_scene_slug: z.string().nullable().optional(), reference_measurement: referenceMeasurementSchema,
});

function readFrozenReferenceMeasurements(pack?: string) {
  try {
    const contracts: unknown = JSON.parse(pack ?? "{}").designContracts;
    if (!Array.isArray(contracts)) return [];
    return contracts.filter(item => item && Object.hasOwn(item, "reference_measurement"))
      .map(item => frozenReferenceSchema.parse(item));
  } catch (error) {
    if (!pack || error instanceof SyntaxError) return []; // Old snapshots did not have a contract.
    throw error;
  }
}

export async function publishVerifiedVideo(input: unknown, context: ToolContext) {
  const { batch, revision_plans, revision_policy, reference_observations } = publishInput.parse(input);
  const { run_id } = batch;
  const run = await runFor(context.call, run_id);
  if (run.status !== "running" && run.status !== "claimed") throw new Error("只有已领取或执行中的执行单可追加批次");
  const previous = run.batches.at(-1)?.id ?? null;
  if (batch.expected_previous_batch_id !== undefined && batch.expected_previous_batch_id !== previous) throw new Error("已有新批次，请刷新后再提交");
  for (const output of batch.outputs) {
    output.label = output.label.trim();
    output.ref = output.ref.trim().replace(/^\/(?=deliverables\/)/, "");
    if (!output.label || !output.ref) throw new Error("每项产物都需要名称和引用");
  }
  const videos = batch.outputs.filter(item => isVideoOutput(item.ref));
  if (!videos.length) {
    if (reference_observations.length) throw new Error("参考验收必须指向本批实际交付的视频");
    return context.call("addRunBatch", { ...batch, expected_previous_batch_id: previous });
  }
  const frozen = readFrozenReferenceMeasurements(run.task_pack_json);
  for (const observation of reference_observations) {
    if (!frozen.some(item => item.id === observation.contract_id)) throw new Error("参考验收不属于该执行单冻结的设计契约");
    if (videos.filter(video => video.ref === observation.output_ref).length !== 1) throw new Error("参考实测必须指向本批唯一成片");
  }
  if (batch.checks?.some(check => check.check.startsWith("参考实测 · "))) throw new Error("参考实测结论由交付工具计算，请提交取样数据");
  const { annotations } = batch.responds_to.length
    ? await context.call("listAnnotations", { run_id }) as { annotations: Note[] }
    : { annotations: [] };
  const selected = new Set(batch.responds_to);
  const sourceRef = (note: Note) => note.anchor?.output_ref || run.batches.find(item => item.id === note.batch_id)
    ?.outputs.find(item => item.label === note.output_label && /\.(mp4|webm)$/i.test(item.ref))?.ref;
  const revisions = annotations.filter(note => selected.has(note.id) && !note.audio_anchor && note.kind !== "keep" && (note.anchor || note.address)
    && /\.(mp4|webm)$/i.test(sourceRef(note) ?? ""));
  if (revisions.some(note => batch.response_versions[note.id] !== note.req_version)) throw new Error("批注要求已更新，请重新勾选当前版本");
  const oldOutputs = new Set(run.batches.flatMap(item => item.outputs.map(output => output.ref.replace(/^\/(?=deliverables\/)/, ""))));
  if (videos.some(item => !/^deliverables\//.test(item.ref) || oldOutputs.has(item.ref))) throw new Error("请在 deliverables 中使用一个尚未交付的视频新路径");
  const plans = new Map<number, Awaited<ReturnType<typeof prepareRevision>>>();
  for (const note of revisions) {
    const ref = revision_plans[note.id];
    const head = note.comments.reduce((latest, c) => c.kind === "note" && c.req_version === note.req_version ? Math.max(latest,c.id) : latest, 0);
    if (!ref && head) throw new Error("该批注有跟进：请先读当前讨论并准备返工，再带计划交付");
    if (ref && !/^deliverables\/revision-plan-[a-zA-Z0-9]+\/plan\.json$/.test(ref)) throw new Error("返工计划引用不正确");
    const plan = ref ? JSON.parse(await readFile(await refPath(ref, "existing"), "utf8")) : await prepareRevision(run_id,note.id,context.call);
    if (plan.run_id !== run_id || plan.annotation_id !== note.id) throw new Error("返工计划与当前批注不匹配");
    if (plan.req_version !== note.req_version) throw new Error("要求版本已变：请重新准备返工");
    if ((plan.discussion_head ?? 0) !== head) throw new Error("这条批注有新的跟进：请重读并重新准备返工");
    plans.set(note.id,plan);
  }
  const folder = await newDirectory("video-check-");
  const evidence = folder.ref + "/verification.json";
  const finish = trace(context, run_id, "ffmpeg-editing", await ffmpegVersion().catch(() => null), "video-delivery-check");
  const inspection = createRevisionMediaInspection();
  const verified: { media: Awaited<ReturnType<typeof verifyVideoOutput>>; output: Awaited<ReturnType<typeof artifact>>; path: string }[] = [];
  try {
    for (const video of videos) {
      const path = await refPath(video.ref, "existing");
      const output = await artifact(video.ref, path);
      const media = await inspection.video(path, output.sha256);
      verified.push({ media, output, path });
    }
    await writeEvidence(evidence, { files: verified.map(item => ({ ...item.media, ref: item.output.ref, sha256: item.output.sha256 })) });
    const report = await artifact(evidence, await refPath(evidence, "existing"));
    const tracedVideos = verified.map(item => item.output).filter(item => lciArtifactSchema.safeParse(item).success).slice(0, 19);
    await finish("success", { evidence, artifacts: [...tracedVideos, report] });
  } catch (error) {
    await finish("failed", { error_code: "video_verification_failed" });
    throw error;
  }

  const checks: Check[] = [...(batch.checks ?? []), { check: "FFmpeg 完整解码", result: "pass",
    note: "已核验视频实际尺寸、帧率、帧数和时长，并完整解码。", evidence }];
  const outputs = [...batch.outputs, { label: "视频校验证据", ref: evidence }];
  const eligible = frozen.filter(item => batch.full_timeline || (item.reference_scene_slug && batch.covers.some(cover => cover.trim() === item.reference_scene_slug))
    || reference_observations.some(observation => observation.contract_id === item.id));
  if (eligible.length > 12) throw new Error("同一批次最多验收 12 个参考动效契约，请分批交付");
  for (const [index, item] of eligible.entries()) {
    const observation = reference_observations.find(result => result.contract_id === item.id);
    if (observation) {
      const video = verified.find(result => result.output.ref === observation.output_ref)!;
      if (video.output.sha256 !== observation.sha256) throw new Error("成片与取样时的文件不一致，请复测");
      validateReferenceSamples(observation.samples, video.media);
    }
    const results = compareReferenceMeasurements(item.reference_measurement, observation?.samples);
    const verdict = results.some(result => result.result === "fail") ? "fail" : results.some(result => result.result === "manual") ? "manual" : "pass";
    const report = folder.ref + `/reference-${index + 1}.json`;
    await writeEvidence(report, { version: 1, contract_id: item.id, segment_id: item.segment_id, scope: item.scope,
      reference: item.reference_measurement, observed: observation ?? null,
      reference_values: measureReferenceSamples(item.reference_measurement.samples),
      actual_values: measureReferenceSamples(observation?.samples ?? {}), checks: results, verdict });
    outputs.push({ label: `参考实测证据 · ${item.scope}`, ref: report });
    checks.push({ check: `参考实测 · ${item.scope.slice(0, 90)} · ${item.id}`, result: verdict, evidence: report,
      note: results.map(result => result.label + "：" + (result.result === "manual" ? "待人工"
        : `${Number(result.actual!.toFixed(2))}${result.unit}（${result.result === "pass" ? "通过" : "超差或停播"}）`)).join("；") });
  }
  const sourceRefs = new Set(revisions.map(sourceRef));
  const discussionHeads: Record<string, number> = { ...batch.response_discussion_heads };
  const covers = new Set(batch.covers);
  let fullTimeline = batch.full_timeline ?? (revisions.length > 0 ? true : undefined);
  const reportedChecks = new Set(checks.map(check => check.check));

  for (const note of revisions) {
    const finishRevision = trace(context, run_id, "director-revision-check", "1.0.0", "picture-revision");
    let traced = false;
    try {
      const plan = plans.get(note.id)!;
      const matches = videos.filter(output => output.label === note.output_label);
      const revised = videos.length === 1 && sourceRefs.size === 1 ? videos[0] : matches.length === 1 ? matches[0] : null;
      if (!revised) throw new Error("批注指向不同成片时，请用原产物名称分别填写对应的返工视频");
      const report = folder.ref + "/revision-" + note.id + ".json";
      const result = await verifyRevision(plan, revised.ref, report, context.call, revision_policy, inspection);
      if (!result.batch_args) {
        await finishRevision("failed", { error_code: "revision_mismatch", evidence: report });
        traced = true;
        throw new Error("批注 #" + note.id + " 的返工视频规格或音轨不一致。核对报告：" + report);
      }
      discussionHeads[String(note.id)] = result.batch_args.response_discussion_heads[note.id]!;
      const reportAsset = await artifact(report, await refPath(report, "existing"));
      await finishRevision("success", { evidence: report, artifacts: [reportAsset] });
      traced = true;
      outputs.push({ label: "批注 #" + note.id + " 返工证据", ref: report });
      for (const check of result.batch_args.checks as Check[]) {
        const name = "批注 #" + note.id + " · " + check.check;
        if (!reportedChecks.has(name)) checks.push({ ...check, check: name });
        reportedChecks.add(name);
      }
      for (const address of result.batch_args.covers as string[]) covers.add(address);
      if (!result.batch_args.full_timeline) fullTimeline = undefined;
    } catch (error) {
      if (!traced) await finishRevision("failed", { error_code: "revision_verification_failed" });
      throw error;
    }
  }

  for (const item of verified) {
    if (await sha256(item.path) !== item.output.sha256) throw new Error("视频在校验后发生变化，请重新提交");
  }
  const publication = trace(context, run_id, "muse-file-distribution", "local-1", "video-publication");
  try {
    const result = await context.call("addRunBatch", { ...batch, outputs, checks, covers: [...covers], full_timeline: fullTimeline,
      response_discussion_heads:discussionHeads, expected_previous_batch_id: previous });
    await publication("success", { evidence });
    return result;
  } catch (error) {
    await publication("failed", { error_code: "video_publication_failed", evidence });
    throw error;
  }
}
