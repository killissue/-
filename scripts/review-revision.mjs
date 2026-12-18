// Pre/postflight for one precisely anchored picture revision. It never submits or accepts a batch.
import { createReadStream } from "node:fs";
import { readFile, realpath, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { relative, resolve, isAbsolute, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";
import { requireReusableContactAudio } from "../shared/contact-audio.mjs";
import { directorCall } from "./lib/director-api.mjs";
import { fingerprintAudio, verifyVideoOutput } from "./lib/video-output.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const id = z.number().int().positive();
const planSchema = z.object({
  run_id: id, annotation_id: id, req_version: id, source_batch_id: z.string(), previous_batch_id: z.string(),
  discussion_head: z.number().int().nonnegative().default(0),
  source_ref: z.string(), source_sha256: z.string().regex(/^[\da-f]{64}$/),
});
const call = (action, args) => directorCall(action, args, process.env.DIRECTOR_URL);
const deliveries = () => resolve(root, process.env.DIRECTOR_DELIVERABLES_DIR || "deliverables");

function beyond(base, path) {
  const rel = relative(base, path);
  return rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel);
}
export async function refPath(ref, mode) {
  const parts = ref.replace(/^\//, "").split("/");
  const bucket = parts.shift();
  if ((bucket !== "deliverables" && !(mode === "source" && bucket === "viz3d-run")) ||
      !parts.length || parts.some(part => !part || part === "." || part === ".." || /[\\?#:%]/.test(part))) {
    throw new Error("请选择可核验的本机批次文件；新片和证据必须在 deliverables 中");
  }
  const base = await realpath(bucket === "deliverables" ? deliveries() : resolve(root, "library/试跑证据"));
  const path = resolve(base, ...parts);
  const actual = mode === "new" ? await realpath(resolve(path, "..")) : await realpath(path);
  if (beyond(base, actual)) throw new Error("文件路径越出批次目录");
  if (mode === "new") return resolve(actual, parts.at(-1));
  if (!(await stat(actual)).isFile()) throw new Error("批次产物不是文件");
  return actual;
}
export async function sha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
export function createRevisionMediaInspection() {
  const videos = new Map(), audios = new Map();
  const reuse = (map, path, hash, read) => {
    const key = JSON.stringify([path, hash]);
    if (!map.has(key)) map.set(key, read());
    return map.get(key);
  };
  return {
    video: (path, hash) => reuse(videos, path, hash, () => verifyVideoOutput(path)),
    audio: (path, hash, start) => reuse(audios, path, hash, () => fingerprintAudio(path, start)),
  };
}

async function origin(runId, annotationId, action, candidate) {
  const plan = await action("getRunRevisionPlan", { run_id: runId, annotation_ids: [annotationId], ...(candidate && {candidate_ref:candidate}) });
  const note = plan.annotations[0];
  const source = plan.source_outputs?.[0];
  const target = plan.targets?.[annotationId] ?? (note?.anchor ? {kind:"geometry",anchor:note.anchor} : null);
  if (target?.kind==="audio" || note?.audio_anchor) throw new Error("这是音频批注，不走画面返工检查；请按音频目标试听与回应");
  if (!target || note.kind === "keep" || !plan.scenes.length || plan.unmapped_annotation_ids.length) {
    throw new Error("这条批注没有可核验的点位或整帧时间和冻结场景；请明确原件与范围");
  }
  if (source?.status !== "ready") throw new Error(source?.message || "原件不能核验，停止返工");
  if (!/\.(mp4|webm)$/i.test(source.output.ref)) throw new Error("此 Skill 只验收 MP4 / WebM 视频原件");
  let previous = plan.previous_batch_id, published = plan.candidate_is_published;
  if (previous === undefined || (candidate && published === undefined)) {
    // Compatibility with a server that predates the scoped revision-plan response.
    const { runs } = await action("listRuns", { run_id: runId });
    const run = runs.find(item => item.id === runId);
    previous = run?.batches.at(-1)?.id;
    published = run?.batches.some(batch=>batch.outputs.some(output=>output.ref.replace(/^\.?\//,"") === candidate));
  }
  if (!previous) throw new Error("没有可核验的原批次");
  return { plan, note, source, previous, published, target, discussion: plan.discussion?.[annotationId] };
}
function match(lock, now) {
  if (now.note.req_version !== lock.req_version) throw new Error("要求版本已变：请重新 prepare");
  if ((now.discussion?.head ?? 0) !== lock.discussion_head) throw new Error("这条批注有新的跟进：请重读并重新准备返工");
  if (now.source.batch_id !== lock.source_batch_id || now.source.output.ref !== lock.source_ref) throw new Error("批注原件已变：请重新 prepare");
  if (now.previous !== lock.previous_batch_id) throw new Error("已有新批次：请先核对再重新 prepare");
}

export function compareUnchangedAudio(before, after) {
  if (before.length !== after.length) return { result: "fail", note: "音轨数量改变" };
  if (!before.length) return { result: "pass", note: "原版和返工版均无音轨" };
  let unknownPlacement = false;
  for (let i = 0; i < before.length; i++) {
    const a = before[i], b = after[i];
    const badTiming = a.offset_from_video_seconds !== null && b.offset_from_video_seconds !== null &&
      Math.abs(a.offset_from_video_seconds - b.offset_from_video_seconds) > 0.001;
    const badAudio = a.sha256 !== b.sha256 || a.sample_rate !== b.sample_rate || a.channels !== b.channels || a.layout !== b.layout;
    if (badTiming || badAudio) return { result: "fail", note: `第 ${i + 1} 条音轨：${[
      badTiming && "相对画面的起点偏移", badAudio && "解码内容或声道规格改变",
    ].filter(Boolean).join("；")}` };
    if (a.offset_from_video_seconds === null || b.offset_from_video_seconds === null) unknownPlacement = true;
  }
  return unknownPlacement
    ? { result: "manual", note: "解码音频一致，但容器未提供起点；请对照试听同步" }
    : { result: "pass", note: "解码音频内容、声道规格及相对画面的音轨起点一致" };
}

export async function prepareRevision(run_id, annotation_id, action = call) {
  const now = await origin(run_id, annotation_id, action);
  const source_ref = now.source.output.ref;
  const lock = planSchema.parse({ run_id, annotation_id, req_version: now.note.req_version,
    discussion_head: now.discussion?.head ?? 0, source_batch_id: now.source.batch_id, previous_batch_id: now.previous,
    source_ref, source_sha256: await sha256(await refPath(source_ref, "source")) });
  return { ...lock, request: now.note.text, prompt: now.note.prompt, anchor: now.note.anchor, target: now.target, discussion: now.discussion, scenes: now.plan.scenes,
    ...(now.plan.revision_scope && {revision_scope:now.plan.revision_scope}) };
}

export async function verifyRevision(input, b, c, action = call, policy = { preserve_video_specs: true, preserve_audio: true }, inspection = createRevisionMediaInspection()) {
  const lock = planSchema.parse(input);
  const now = await origin(lock.run_id, lock.annotation_id, action, b);
  match(lock, now);
  if (!/^deliverables\/.+\.(mp4|webm)$/i.test(b) || !/^deliverables\/.+\.json$/i.test(c)) throw new Error("新交付必须是 deliverables 下的 MP4 / WebM 与 JSON 证据");
  if (now.published) {
    throw new Error("新片已在历史交付登记；请使用本次新路径");
  }
  const sourcePath = await refPath(lock.source_ref, "source");
  const revisedPath = await refPath(b, "existing");
  const evidencePath = await refPath(c, "new");
  const beforeSha = await sha256(sourcePath), afterSha = await sha256(revisedPath);
  if (beforeSha !== lock.source_sha256) throw new Error("原件内容在准备后发生变化；请恢复");
  if (sourcePath === revisedPath || beforeSha === afterSha) throw new Error("返工片与原件路径或内容相同，不记新交付");
  const beforeVideo = await inspection.video(sourcePath, beforeSha);
  const afterVideo = await inspection.video(revisedPath, afterSha);
  if (now.target.kind === "frame" && now.target.media_time >= beforeVideo.duration_seconds - 0.000001)
    throw new Error("整帧批注的时间已超出原视频范围，请核对原批次");
  const stable = ["width", "height", "frames"].every(key => beforeVideo[key] === afterVideo[key]) &&
    Math.abs(beforeVideo.fps - afterVideo.fps) < 0.001 && Math.abs(beforeVideo.duration_seconds - afterVideo.duration_seconds) <= 0.002;
  const beforeAudio = await inspection.audio(sourcePath, beforeSha, beforeVideo.start_seconds),
    afterAudio = await inspection.audio(revisedPath, afterSha, afterVideo.start_seconds);
  const audio = compareUnchangedAudio(beforeAudio, afterAudio);
  const videoCheck = stable
    ? { result: "pass", note: "两版均可完整解码，画幅、帧率、帧数和时长一致" }
    : policy.preserve_video_specs
      ? { result: "fail", note: "两版解码成功，但至少一项原技术规格已变更" }
      : { result: "manual", note: "本批允许调整视频规格，实际参数已记录，请审片确认" };
  const audioCheck = !policy.preserve_audio && audio.result === "fail"
    ? { result: "manual", note: "本批允许调整音轨。实测差异：" + audio.note + "。请审片确认。" } : audio;
  match(lock, await origin(lock.run_id, lock.annotation_id, action));
  if (await sha256(sourcePath) !== beforeSha || await sha256(revisedPath) !== afterSha) throw new Error("核验期间文件发生变化，请重新验收");
  let inheritedContactAudio;
  if (policy.preserve_audio && beforeAudio.length) {
    const {runs} = await action("listRuns",{run_id:lock.run_id});
    const run = runs.find(item => item.id === lock.run_id);
    const sourceBatch = run?.batches.find(item => item.id === lock.source_batch_id);
    if (!sourceBatch) throw new Error("原音轨批次已不可核验");
    const source = {ref:lock.source_ref.replace(/^\//,""),sha256:beforeSha};
    const receipt = requireReusableContactAudio({...run,batches:[sourceBatch]},source);
    if (receipt && audio.result === "pass" && /\.mp4$/i.test(b))
      inheritedContactAudio = {...receipt,ref:b,sha256:afterSha};
  }
  const checks = [
    { check: "批注原件与要求版本", result: "pass", note: `核验原批 ${lock.source_batch_id} 的文件哈希、要求 v${lock.req_version} 与当版跟进`, evidence: c },
    { check: "新片解码与保留规格", ...videoCheck, evidence: c },
    { check: "音轨内容与起点", ...audioCheck, evidence: c },
    { check: "画面改动与保留项", result: "manual", note: "请以批注锚点对照原片和新片，核对改动及应保留的画面细节", evidence: c },
  ];
  const report = { schema_version: 1, ...lock, target: now.target, policy, revised: { ref: b, sha256: afterSha },
    source_video: beforeVideo, revised_video: afterVideo, source_audio: beforeAudio, revised_audio: afterAudio, checks };
  await writeFile(evidencePath, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  const batch_args = checks.some(item => item.result === "fail") ? null : {
    run_id: lock.run_id, note: "审片返工：技术证据已附，画面改动待人工对照",
    outputs: [{ label: "返工成片", ref: b }, { label: "验收证据", ref: c }],
    // Lock review alignment to the original batch coverage rather than treating a trimmed asset as a full timeline.
    covers: now.plan.source_batch.covers,
    ...(now.plan.source_batch.full_timeline && Math.abs(beforeVideo.duration_seconds - afterVideo.duration_seconds) <= 0.002
      ? { full_timeline: true } : {}),
    responds_to: [lock.annotation_id], response_versions: { [lock.annotation_id]: lock.req_version },
    response_discussion_heads: { [lock.annotation_id]: lock.discussion_head },
    expected_previous_batch_id: lock.previous_batch_id, checks,
    ...(inheritedContactAudio ? {contact_audio:inheritedContactAudio} : {}),
  };
  return { evidence: c, batch_args };
}

async function main(args) {
  const [mode, a, b, c] = args;
  if (args.length !== 4 || !["prepare", "verify"].includes(mode)) throw new Error(
    "用法：review-revision.mjs prepare <run> <annotation> <plan.json> 或 verify <plan.json> <deliverables/video.mp4> <deliverables/report.json>");
  if (mode === "prepare") {
    const summary = await prepareRevision(id.parse(Number(a)), id.parse(Number(b)));
    await writeFile(c, JSON.stringify(summary, null, 2) + "\n", { flag: "wx" });
    console.log(JSON.stringify(summary));
    return;
  }
  const { evidence, batch_args } = await verifyRevision(JSON.parse(await readFile(a, "utf8")), b, c);
  console.log(JSON.stringify({ evidence, batch_args }, null, 2));
  if (!batch_args) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
