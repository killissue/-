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
  if (existsSync(path)) return path;
  const local = resolve(root, "work/tools/media", name + suffix);
  if (existsSync(local)) return local;
  throw new Error(`缺少本机 ${name}`);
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

type Box = {left:number;top:number;right:number;bottom:number};
type Point = {x:number;y:number;count:number};
// Deliberately limited to one compact subject on a stable, nearly uniform background.
export function subjectCenter(frame: Buffer, box: Box, background: number[]): Point | null {
  const {left,top,right,bottom}=box;
  if (right-left<8 || bottom-top<8) return null;
  let border=0, matching=0, count=0, x=0,y=0,minX=right,minY=bottom,maxX=left,maxY=top;
  for(let row=top;row<bottom;row++) for(let col=left;col<right;col++) {
    const offset=(row*width+col)*3;
    const d=Math.max(Math.abs(background[0]!-frame[offset]!),Math.abs(background[1]!-frame[offset+1]!),
      Math.abs(background[2]!-frame[offset+2]!));
    if(row===top||row===bottom-1||col===left||col===right-1) {
      border++; if(d<19) matching++; else if(d>35) return null;
    } else if(d>35) {
      count++; x+=col; y+=row;
      minX=Math.min(minX,col); maxX=Math.max(maxX,col); minY=Math.min(minY,row); maxY=Math.max(maxY,row);
    }
  }
  const fill=count/((maxX-minX+1)*(maxY-minY+1));
  return matching>=border*.9 && count>=12 && fill>=.55 ? {x:x/count,y:y/count,count} : null;
}

export function supportsScreenReversal(before: Buffer, center: Buffer, after: Buffer, box: Box) {
  const corner=(box.top*width+box.left)*3;
  const background=[before[corner]!,before[corner+1]!,before[corner+2]!];
  const a=subjectCenter(before,box,background), b=subjectCenter(center,box,background), c=subjectCenter(after,box,background);
  if(!a||!b||!c||Math.max(a.count,b.count,c.count)>1.3*Math.min(a.count,b.count,c.count)) return false;
  const dx=b.x-a.x,dy=b.y-a.y,ex=c.x-b.x,ey=c.y-b.y;
  const first=Math.hypot(dx,dy), second=Math.hypot(ex,ey);
  return first>=1.5 && second>=1.5 && dx*ex+dy*ey<=-.75*first*second;
}

function halfFrame(frame: Buffer) {
  const out=Buffer.alloc(width*height*3/4);
  for(let y=0;y<height/2;y++) for(let x=0;x<width/2;x++) for(let c=0;c<3;c++) {
    const at=((2*y)*width+2*x)*3+c;
    out[(y*(width/2)+x)*3+c]=Math.round((frame[at]!+frame[at+3]!+frame[at+width*3]!+frame[at+width*3+3]!)/4);
  }
  return out;
}

export function motionThumbnail(frame: Buffer, w=width, h=height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w);
  header.writeUInt32BE(h, 4);
  header[8] = 8;
  header[9] = 2;
  const scanlines = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) {
    frame.copy(scanlines, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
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
  const { frames, frameAt, box } = await decodeMotionRange(localMediaTool(root, "ffmpeg"), file, range);
  const { left, top, right, bottom } = box;
  const pixels = (right - left) * (bottom - top);
  const activity = [0], displacement = [0];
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
  const points = locateMotionPoints(activity, displacement).map(point => {
    const before=Math.max(0,point.frame-6), after=Math.min(frames-1,point.frame+6);
    const still=(frame:number)=>({frame,thumbnail:motionThumbnail(halfFrame(frameAt(frame)),width/2,height/2)});
    const reversal=point.kind==="rebound"
      ? supportsScreenReversal(frameAt(before),frameAt(point.frame),frameAt(after),{left,top,right,bottom})?"supported" as const:"unconfirmed" as const
      : undefined;
    return {...point,thumbnail:motionThumbnail(frameAt(point.frame)),evidence:{before:still(before),after:still(after),reversal}};
  });
  return motionAnalysisSchema.parse({id:randomUUID(), at:new Date().toISOString(), range, aspect, frames, points});
}

export async function decodeMotionRange(tool: string, file: string, range: MotionRange, format?: "mov" | "matroska") {
  const count = Math.ceil((range.end - range.start) * motionFps - 0.000001);
  const { stdout } = await exec(tool, ["-nostdin", "-hide_banner", "-loglevel", "error",
    "-protocol_whitelist", "file,pipe", "-ss", String(range.start), "-threads", "2", ...(format ? ["-f", format] : []), "-i", file,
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
  const frameAt = (i: number) => stdout.subarray(i * stride, (i + 1) * stride);
  return { frames, frameAt, box:{left,top,right,bottom}, width, height };
}
