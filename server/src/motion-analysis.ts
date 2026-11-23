import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { deflateSync } from "node:zlib";
import { motionAnalysisSchema, motionFps, type MotionRange, type MotionAnalysis } from "../../shared/motion-reference";

const exec = promisify(execFile);
const width = 128;
const height = 72;
const stride = width * height * 3;
type Landmark = Pick<MotionAnalysis["points"][number], "kind" | "frame">;

export function localMediaTool(root: string, name: "ffmpeg" | "ffprobe") {
  const suffix = process.platform === "win32" ? ".exe" : "";
  const binary = name === "ffmpeg" ? `ffmpeg-static/ffmpeg${suffix}`
    : `ffprobe-static/bin/${process.platform}/${process.arch}/ffprobe${suffix}`;
  const path = resolve(root, "integrations/67js/node_modules", binary);
  if (!existsSync(path)) throw new Error(`缺少本机 ${name}`);
  return path;
}

export async function probeMotionVideo(root: string, file: string) {
  const tool = localMediaTool(root, "ffprobe");
  const { stdout } = await exec(tool, ["-v", "error", "-protocol_whitelist", "file,pipe", "-select_streams", "V:0",
    "-show_streams", "-show_format", "-of", "json", file], { windowsHide: true, timeout: 8000, maxBuffer: 64_000 })
    .catch(() => { throw new Error("FFprobe 无法读取这段收藏视频"); });
  const info = JSON.parse(stdout);
  const stream = info.streams?.[0];
  const duration = Number(stream?.duration) || Number(info.format?.duration);
  if (!stream?.width || !stream.height || !Number.isFinite(duration) || duration < 0.5) {
    throw new Error("需要一段至少 0.5 秒、时长可读取的本地视频");
  }
  const [sarX, sarY] = String(stream.sample_aspect_ratio ?? "").split(":").map(Number);
  const sar = sarX && sarY ? sarX / sarY : 1;
  const rotation = Number(stream.side_data_list?.find((item: {rotation?: number}) => item.rotation !== undefined)?.rotation ?? stream.tags?.rotate ?? 0);
  const ratio = stream.width * sar / stream.height;
  const aspect = Math.abs(rotation) % 180 === 90 ? 1 / ratio : ratio;
  return { duration, aspect: Math.min(40, Math.max(1 / 40, aspect)) };
}

export function locateMotionPoints(activity: number[], displacement: number[]): Landmark[] {
  const signal = activity.map((value, i) => (value * 2 + (activity[i - 1] ?? value) + (activity[i + 1] ?? value)) / 4);
  const largest = Math.max(...signal);
  const floor = [...signal].sort((a, b) => a - b)[Math.floor(signal.length / 5)] ?? 0;
  const threshold = Math.max(0.35, largest * 0.12, floor * 1.6);
  const active = (i: number) => signal[i]! >= threshold;
  const onset = signal.findIndex((_, i) => i > 0 && active(i) && (active(i + 1) || active(i + 2)));
  if (onset < 0) return [];
  const peak = signal.indexOf(Math.max(...signal.slice(onset)), onset);
  let last = signal.length - 1;
  while (last > peak && !active(last)) last--;
  const points: Landmark[] = [{kind: "onset", frame: onset}, {kind: "peak", frame: peak}];
  // A return toward the initial appearance suggests a rebound. We require a sustained change.
  const stop = Math.min(displacement.length - 3, last);
  for (let frame = onset + 2; frame <= stop; frame++) {
    const here = displacement[frame]!;
    if (here < Math.max(1.2, threshold * 2) || here < displacement[frame - 1]!) continue;
    if ([1, 2, 3].every(offset => displacement[frame + offset]! < here - threshold / 2)) {
      points.push({ kind: "rebound", frame });
      break;
    }
  }
  if (signal.length - last >= 7) points.push({ kind:"settle", frame:last + 1 });
  return points.sort((a,b) => a.frame - b.frame);
}

function thumbnail(frame: Buffer) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const scanlines = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y++) {
    frame.copy(scanlines, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const chunk = (name: string, data: Buffer) => {
    const payload = Buffer.concat([Buffer.from(name, "ascii"), data]);
    const size = Buffer.alloc(4);
    const crc = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    crc.writeUInt32BE(Bun.hash.crc32(payload));
    return Buffer.concat([size, payload, crc]);
  };
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", header),
    chunk("IDAT", deflateSync(scanlines)), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}

export async function analyzeMotionVideo(root: string, file: string, range: MotionRange) {
  const { duration, aspect } = await probeMotionVideo(root, file);
  if (range.end > duration + 0.0001) throw new Error(`片段终点超出视频时长（${duration.toFixed(3)} 秒）`);
  const count = Math.ceil((range.end - range.start) * motionFps - 0.000001);
  const { stdout } = await exec(localMediaTool(root, "ffmpeg"), ["-nostdin", "-hide_banner", "-loglevel", "error",
    "-protocol_whitelist", "file,pipe", "-ss", String(range.start), "-threads", "2", "-i", file,
    "-map", "0:V:0", "-an", "-sn", "-dn", "-filter_threads", "1", "-vf",
    `fps=${motionFps}:start_time=0,scale=${width}:${height}:flags=area,format=rgb24`, "-c:v", "rawvideo",
    "-threads", "1", "-frames:v", String(count), "-f", "rawvideo", "pipe:1"],
  { encoding: "buffer", windowsHide: true, timeout: 22_000, maxBuffer: stride * count + 65_536 })
    .catch(() => { throw new Error("FFmpeg 无法抽取这个片段。请检查视频是否能播放，或缩短片段后重试。"); });
  const frames = Math.floor(stdout.length / stride);
  if (frames < 3) throw new Error("选区内可读视频帧过少");
  const [x, y, w, h] = range.region;
  const left = Math.floor(x * width / 100), right = Math.ceil((x + w) * width / 100);
  const top = Math.floor(y * height / 100), bottom = Math.ceil((y + h) * height / 100);
  const pixels = (right - left) * (bottom - top);
  const activity = [0], displacement = [0];
  const frameAt = (i: number) => stdout.subarray(i * stride, (i + 1) * stride);
  const first = frameAt(0);
  const delta = (a: Buffer, b: Buffer, p: number) => Math.max(0, Math.abs(a[p]! - b[p]!) - 9,
    Math.abs(a[p + 1]! - b[p + 1]!) - 9, Math.abs(a[p + 2]! - b[p + 2]!) - 9);
  for (let i = 1; i < frames; i++) {
    const current = frameAt(i), previous = frameAt(i - 1);
    let change = 0, fromStart = 0;
    for (let row = top; row < bottom; row++) {
      for (let col = left; col < right; col++) {
        const pixel = (row * width + col) * 3;
        change += delta(current, previous, pixel);
        fromStart += delta(current, first, pixel);
      }
    }
    activity.push(change / pixels);
    displacement.push(fromStart / pixels);
  }
  const points = locateMotionPoints(activity, displacement).map(point => ({...point, thumbnail:thumbnail(frameAt(point.frame))}));
  return motionAnalysisSchema.parse({id:randomUUID(), at:new Date().toISOString(), range, aspect, frames, points});
}
