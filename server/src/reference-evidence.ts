import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { probeStreams } from "../../scripts/lib/video-output.mjs";
import { referenceVideoRef, validateReferenceSamples, type ReferenceMeasurement } from "../../shared/reference-measurement";

export async function verifyReferenceSource(deliverables: string, measurement: ReferenceMeasurement) {
  const base = await realpath(deliverables);
  const ref = referenceVideoRef.parse(measurement.ref);
  const file = await realpath(resolve(base, ref.slice("deliverables/".length)));
  const path = relative(base, file);
  if (!path || isAbsolute(path) || path === ".." || path.startsWith(".." + sep) || !(await stat(file)).isFile()) {
    throw new Error("参考视频必须是交付目录内的本地文件");
  }
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest("hex") !== measurement.sha256) throw new Error("参考视频内容已变化，请复测并更新实测记录");
  const info = await probeStreams(file);
  const video = info.streams?.find((stream: {codec_type: string}) => stream.codec_type === "video");
  const duration_seconds = Number(video?.duration) || Number(info.format?.duration);
  if (!video?.width || !Number.isFinite(duration_seconds) || duration_seconds <= 0) throw new Error("无法核实参考视频的画面宽度和时长");
  validateReferenceSamples(measurement.samples, { duration_seconds, width: video.width });
  if(measurement.version===2 && measurement.visual.reference_start_ms+measurement.visual.duration_ms>duration_seconds*1000+1e-6)
    throw Error("视觉量尺参考窗口超出视频范围");
}
