import { randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import { mkdir, readdir, readFile, realpath, rename, stat, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";
import {
  maxReviewClips, maxReviewUpload, reviewEditFrames, reviewEditId, reviewEditOutput, reviewEditReference,
  reviewEditRequest, reviewEditRunId, reviewUploadChunk, type ReviewEditAsset,
} from "../../shared/review-video-edit";
import { audioTimelineMatchesOutputs, reviewAudioSchema } from "../../shared/review-audio";
import { finalOnlyReviewOutputs, finalReviewBatchId } from "../../shared/review-timeline";
import { probeStreams, runFfmpeg } from "../../runtime/lib/video-output.mjs";
import { sha256 } from "../../runtime/review-revision.mjs";

const audioFileRef = z.string().max(600)
  .regex(/^deliverables\/(?:[a-z0-9_-]+\/)+[a-z0-9_-]+\.(wav|tsv|json)$/iu);
const reviewEditAudioPackage = z.object({
  version: z.literal(1),
  source_sha256: z.string().regex(/^[0-9a-f]{64}$/u).optional(),
  mix_ref: audioFileRef,
  outputs: z.array(z.object({ label: z.string().trim().min(1).max(120), ref: audioFileRef })).min(1).max(408),
  audio_timeline: reviewAudioSchema,
});
export const reviewEditReceipt = z.object({
  request: reviewEditRequest,
  project_id: reviewEditRunId,
  segments: z.array(z.object({ title: z.string(), frames: z.number().int().positive() })).min(1).max(maxReviewClips),
  video: z.object({ width: z.number().int().positive(), height: z.number().int().positive(),
    frames: z.number().int().positive(), bytes: z.number().int().positive() }),
  audio_package: reviewEditAudioPackage.optional(),
});
type ReviewEditReceipt = z.infer<typeof reviewEditReceipt>;

type Output = { label: string; ref: string };
type EditRun = { id: number; project_id: number; status: string; batches: { id: string; outputs: Output[] }[]; outputs: Output[] };
export type ReviewVideoContext = {
  data: string;
  deliverables: string;
  viz3d: string;
  call(action: string, args: unknown): Promise<unknown>;
};
type Media = { width: number; height: number; seconds: number; hasAudio: boolean; frameRate: number };
type Input = { path: string; media: Media; info: Stats };

const uploadsInProgress = new Set<string>();
const editsInProgress = new Set<string>();
const fileInput = ["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm"];
const uploadQuery = z.object({
  run_id: z.coerce.number().int().positive(), id: reviewEditId,
  offset: z.coerce.number().int().nonnegative().max(maxReviewUpload),
  size: z.coerce.number().int().min(1).max(maxReviewUpload),
});

export const reviewEditReceiptPath = (data: string, id: string) => resolve(data, "review-video-edits", `${id}.json`);
const uploadFolder = (data: string, run: number) => resolve(data, "review-video-uploads", String(run));
const uploadFile = (dir: string, id: string) => resolve(dir, `${id}.upload`);

export async function localReviewMedia(ref: string, ctx: Pick<ReviewVideoContext, "deliverables" | "viz3d">) {
  const parts = reviewEditReference.parse(ref).split("/");
  const directory = await realpath(parts.shift() === "deliverables" ? ctx.deliverables : ctx.viz3d);
  const path = await realpath(resolve(directory, ...parts));
  const inside = relative(directory, path);
  if (!inside || inside.split(/[\\/]/u)[0] === ".." || isAbsolute(inside) || !(await stat(path)).isFile()) {
    throw new Error("素材路径超出了工作台媒体目录");
  }
  return path;
}

async function runFor(ctx: ReviewVideoContext, id: number) {
  const { runs } = await ctx.call("listRuns", { run_id: id }) as { runs: EditRun[] };
  const [run] = runs;
  if (!run) throw new Error("找不到原执行单");
  return run;
}

function assetFor(run: EditRun, source: ReviewEditAsset) {
  const batch = source.batch_id === finalReviewBatchId && run.status === "done"
    ? finalOnlyReviewOutputs(run.batches, run.outputs)
    : run.batches.find(item => item.id === source.batch_id)?.outputs;
  const output = batch?.find(item => item.ref === source.ref);
  if (!output) throw new Error("素材不属于这张执行单的指定批次");
  return output;
}

export async function reviewExportSource(ctx:ReviewVideoContext,runId:number,source:ReviewEditAsset) {
  const output=assetFor(await runFor(ctx,runId),source);
  return localReviewMedia(output.ref,ctx);
}

export async function uploadReviewVideo(request: Request, url: URL, ctx: ReviewVideoContext) {
  const args = uploadQuery.parse(Object.fromEntries(url.searchParams));
  const dir = uploadFolder(ctx.data, args.run_id);
  const path = uploadFile(dir, args.id);
  if (uploadsInProgress.has(path)) throw new Error("这个片段正在上传");
  uploadsInProgress.add(path);
  try {
    const body = await request.arrayBuffer();
    const end = args.offset + body.byteLength;
    if (!body.byteLength || body.byteLength > reviewUploadChunk || end > args.size) throw new Error("片段上传区间无效");
    if (args.offset === 0) {
      await runFor(ctx, args.run_id);
      await mkdir(dir, { recursive: true });
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (!entry.isFile() || !/^[a-f0-9-]+\.upload$/i.test(entry.name)) continue;
        const stale = resolve(dir, entry.name);
        const { mtimeMs } = await stat(stale).catch(() => ({ mtimeMs: Date.now() }));
        if (!uploadsInProgress.has(stale) && Date.now() - mtimeMs > 24 * 60 * 60_000) await unlink(stale).catch(() => {});
      }
    } else if ((await stat(path).catch(() => null))?.size !== args.offset) {
      throw new Error("片段上传位置不一致，请重新保存");
    }
    await writeFile(path, new Uint8Array(body), { flag: args.offset === 0 ? "w" : "a" });
    return { offset: end };
  } finally {
    uploadsInProgress.delete(path);
  }
}

function metadata(stderr: string): Media {
  const duration = /Duration: (\d+):(\d+):([\d.]+)/.exec(stderr);
  const streams = stderr.split("Output #")[0] ?? "";
  const video = streams.split(/\r?\n/).find(line => /Stream #\S+.* Video:/u.test(line)) ?? "";
  const dimensions = /(?:^|[ ,])(\d{2,5})x(\d{2,5})(?=[ ,[\r\n]|$)/u.exec(video);
  const rate = /([\d.]+) fps/u.exec(video);
  const frameRate = Number(rate?.[1]);
  const rotation = Number(/rotation of (-?[\d.]+) degrees/i.exec(streams)?.[1] ?? 0);
  const swap = Math.abs(rotation % 180) === 90;
  const width = Number(dimensions?.[swap ? 2 : 1]), height = Number(dimensions?.[swap ? 1 : 2]);
  const seconds = Number(duration?.[1])*3600 + Number(duration?.[2])*60 + Number(duration?.[3]);
  if (!(width >= 2 && height >= 2 && seconds > 0 && frameRate > 0)) throw new Error("无法读取视频的尺寸、时长或帧率");
  return { width, height, seconds, frameRate, hasAudio: /Stream #\S+.* Audio:/u.test(streams) };
}

async function probe(path: string, full = false) {
  const result = await runFfmpeg(["-hide_banner", "-nostdin", "-v", "info", "-xerror", ...fileInput, "-i", path,
    "-map", "0:v:0", ...(full ? ["-map", "0:a?", "-progress", "pipe:1"] : ["-frames:v", "1"]),
    "-nostats", "-f", "null", "-"]);
  const media = metadata(result.stderr);
  const frames = Number([...result.stdout.matchAll(/^frame=(\d+)/gm)].at(-1)?.[1] ?? 0);
  return { ...media, frames };
}

async function prepareAudioEdit(request: ReviewEditReceipt["request"], ctx: ReviewVideoContext,
  source: string, part: string, outputDir: string) {
  const base = await probe(source, true);
  const [clip] = request.clips;
  if (request.clips.length !== 1 || clip?.source.kind !== "asset" ||
    clip.source.ref !== request.base.ref || clip.source.batch_id !== request.base.batch_id ||
    clip.start !== 0 || clip.end !== base.frames || Math.abs(base.frameRate - request.fps) > .01) {
    throw new Error("声音分轨版必须使用指定批次的完整原片与原帧率");
  }
  const dir = await realpath(outputDir);
  const root = await realpath(ctx.deliverables);
  const folder = `review-edit-${request.edit_id}`;
  if (relative(root, dir) !== folder) throw new Error("分轨目录越出交付位置");
  const pathFor = async (ref: string) => {
    const prefix = `deliverables/${folder}/`;
    const name = ref.slice(prefix.length);
    if (!ref.startsWith(prefix) || !/^[a-z0-9_-]+\.(wav|tsv|json)$/iu.test(name)) {
      throw new Error("分轨文件必须位于这次交付的同一目录");
    }
    const path = await realpath(resolve(dir, name));
    if (relative(dir, path) !== name || !(await stat(path)).isFile()) throw new Error("分轨产物不是普通文件");
    return path;
  };
  const manifest = await pathFor(`deliverables/${folder}/audio-package.json`);
  if ((await stat(manifest)).size > 1048576) throw new Error("分轨清单超过 1 MB");
  const audioPackage = reviewEditAudioPackage.parse(JSON.parse(await readFile(manifest, "utf8")));
  const found = await sha256(source);
  if (audioPackage.source_sha256 !== found) throw new Error("分轨工程的原片哈希与指定批次不符");
  const asset = reviewEditOutput(request.edit_id);
  const timeline = audioPackage.audio_timeline;
  const refs = audioPackage.outputs.map(output => output.ref);
  if (timeline.asset_ref !== asset || timeline.media_start_frame !== 0 || timeline.media_frames !== base.frames ||
    timeline.fps !== request.fps || !refs.includes(audioPackage.mix_ref) ||
    !audioTimelineMatchesOutputs(timeline, [...audioPackage.outputs, { ref: asset }]) || new Set(refs).size !== refs.length) {
    throw new Error("分轨清单与原片或试听文件不一致");
  }
  await Promise.all(refs.map(pathFor));
  const mix = await pathFor(audioPackage.mix_ref);
  const signature = async (path: string) => (await runFfmpeg(["-nostdin", "-v", "error",
    ...fileInput, "-i", path, "-map", "0:v:0", "-c:v", "copy", "-f", "streamhash", "-hash", "sha256", "-"])).stdout.trim();
  const pcmInput = ["-protocol_whitelist", "file", "-format_whitelist", "wav", "-i", mix];
  const mixProbe = await probeStreams(mix);
  const mixAudio = mixProbe.streams?.find((stream: { codec_type?: string }) => stream.codec_type === "audio") as
    { duration?: string; duration_ts?: number; sample_rate?: string; nb_samples?: string } | undefined;
  const sampleRate = Number(mixAudio?.sample_rate) || 48000;
  const measured = Number(mixAudio?.nb_samples) || Number(mixAudio?.duration_ts) || Math.round(Number(mixAudio?.duration) * sampleRate);
  if (!Number.isFinite(measured) || Math.abs(measured - Math.round(base.frames * sampleRate / request.fps)) > 1) {
    throw new Error("完整混音的采样长度与原片不一致");
  }
  await runFfmpeg(["-nostdin", "-v", "error", "-xerror", ...fileInput, "-i", source, ...pcmInput,
    "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "224k", "-movflags", "+faststart", part]);
  const actual = await probe(part, true);
  const [before, after] = await Promise.all([signature(source), signature(part)]);
  if (!before || before !== after || actual.frames !== base.frames || !actual.hasAudio || await sha256(source) !== found) {
    throw new Error("分轨导出未保留完整原画面，或原片在导出过程中变化");
  }
  return { audioPackage, actual };
}

export async function renderReviewEdit(input: unknown, ctx: ReviewVideoContext) {
  const request = reviewEditRequest.parse(input);
  const id = request.edit_id;
  if (editsInProgress.has(id)) throw new Error("这个剪辑正在导出");
  editsInProgress.add(id);
  let part: string | null = null;
  try {
    const receiptPath = reviewEditReceiptPath(ctx.data, id);
    const existing = await readFile(receiptPath, "utf8").catch(error => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (existing) {
      const receipt = reviewEditReceipt.parse(JSON.parse(existing));
      if (JSON.stringify(receipt.request) !== JSON.stringify(request)) throw new Error("编辑内容已变化，请重新另存");
      return await ctx.call("publishReviewVideoEdit", { edit_id: id });
    }
    const run = await runFor(ctx, request.run_id);
    const baseOutput = assetFor(run, request.base);
    const dir = uploadFolder(ctx.data, run.id);
    const basePath = await localReviewMedia(request.base.ref, ctx);
    const outputDir = resolve(ctx.deliverables, `review-edit-${id}`);
    if (request.audio_only) {
      part = resolve(outputDir, `cut-${randomUUID()}.part.mp4`);
      const { audioPackage, actual } = await prepareAudioEdit(request, ctx, basePath, part, outputDir);
      const receipt = reviewEditReceipt.parse({ request, project_id: run.project_id,
        segments: [{ title: baseOutput.label.slice(0, 180), frames: actual.frames }],
        video: { width: actual.width, height: actual.height, frames: actual.frames, bytes: (await stat(part)).size },
        audio_package: audioPackage });
      await rename(part, resolve(outputDir, "cut.mp4"));
      await mkdir(resolve(ctx.data, "review-video-edits"), { recursive: true });
      await writeFile(receiptPath, JSON.stringify(receipt), { flag: "wx" });
      return await ctx.call("publishReviewVideoEdit", { edit_id: id });
    }
    const baseMedia = await probe(basePath);
    const inputs: Input[] = [];
    const inputsByPath = new Map<string, number>();
    const uploadPaths = new Set<string>();
    const filters: string[] = [];
    const segments: ReviewEditReceipt["segments"] = [];
    const fps = request.fps;
    const downscale = Math.min(1, 4096 / Math.max(baseMedia.width, baseMedia.height));
    const width = Math.max(2, Math.floor(baseMedia.width * downscale / 2) * 2);
    const height = Math.max(2, Math.floor(baseMedia.height * downscale / 2) * 2);

    for (const [index, clip] of request.clips.entries()) {
      const source = clip.source;
      let path: string, title: string;
      if (source.kind === "asset") {
        title = assetFor(run, source).label;
        path = await localReviewMedia(source.ref, ctx);
      } else {
        title = source.name;
        path = uploadFile(dir, source.id);
        if (uploadsInProgress.has(path) || (await stat(path).catch(() => null))?.size !== source.size) throw new Error(`「${title}」尚未上传完整`);
        uploadPaths.add(path);
      }
      let inputIndex = inputsByPath.get(path);
      if (inputIndex === undefined) {
        inputIndex = inputs.length;
        inputsByPath.set(path, inputIndex);
        inputs.push({ path, media: path === basePath ? baseMedia : await probe(path), info: await stat(path) });
      }
      const media = inputs[inputIndex]!.media;
      if (clip.end > reviewEditFrames(media.seconds + .011, fps)) throw new Error(`「${title}」的出点超出视频时长`);
      const frames = clip.end - clip.start;
      const firstSample = Math.round(clip.start * 48000 / fps);
      const finalSample = Math.round(clip.end * 48000 / fps);
      // A frame must not appear before its source timestamp. Quantize its PTS
      // forward to the first output boundary, just as the browser seeks by time.
      filters.push(`[${inputIndex}:v:0]fps=${fps}:start_time=0:round=up,tpad=stop_mode=clone:stop_duration=${2/fps},` +
        `trim=start_frame=${clip.start}:end_frame=${clip.end},setpts=PTS-STARTPTS,` +
        `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[v${index}]`);
      const end = `asetpts=PTS-STARTPTS[a${index}]`;
      filters.push(media.hasAudio
        ? `[${inputIndex}:a:0]aresample=48000:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,` +
          `atrim=start_sample=${firstSample}:end_sample=${finalSample},${end}`
        : `anullsrc=r=48000:cl=stereo,atrim=end_sample=${finalSample-firstSample},${end}`);
      segments.push({ title: title.slice(0, 180), frames });
    }
    filters.push(segments.map((_, i) => `[v${i}][a${i}]`).join("") +
      `concat=n=${segments.length}:v=1:a=1[sequence][a];[sequence]setpts=N/(${fps}*TB)[v]`);
    const frames = segments.reduce((sum, segment) => sum+segment.frames, 0);
    await mkdir(outputDir, { recursive: true });
    part = resolve(outputDir, `cut-${randomUUID()}.part.mp4`);
    await runFfmpeg(["-hide_banner", "-nostdin", "-v", "error", "-xerror",
      ...inputs.flatMap(item => [...fileInput, "-i", item.path]),
      "-filter_complex_threads", "2", "-filter_complex", filters.join(";"), "-map", "[v]", "-map", "[a]",
      "-frames:v", String(frames), "-r", String(fps), "-fps_mode", "cfr", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-threads", "4",
      "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", part]);
    const actual = await probe(part, true);
    if (actual.frames !== frames || actual.width !== width || actual.height !== height || Math.abs(actual.frameRate-fps) > .01) {
      throw new Error(`导出文件规格不符合剪辑：实际 ${actual.frames} 帧・${actual.width}×${actual.height}・${actual.frameRate} fps，预期 ${frames} 帧・${width}×${height}・${fps} fps`);
    }
    for (const item of inputs) {
      const after = await stat(item.path);
      if (item.info.size !== after.size || item.info.mtimeMs !== after.mtimeMs) throw new Error("导出过程中素材发生变化");
    }
    const receipt = reviewEditReceipt.parse({ request, project_id: run.project_id, segments,
      video: { width, height, frames, bytes: (await stat(part)).size } });
    await rename(part, resolve(outputDir, "cut.mp4"));
    await mkdir(resolve(ctx.data, "review-video-edits"), { recursive: true });
    await writeFile(receiptPath, JSON.stringify(receipt), { flag: "wx" });
    const published = await ctx.call("publishReviewVideoEdit", { edit_id: id });
    await Promise.all([...uploadPaths].map(path => unlink(path).catch(() => {})));
    return published;
  } finally {
    if (part) await unlink(part).catch(() => {});
    editsInProgress.delete(id);
  }
}

export { reviewEditOutput };
