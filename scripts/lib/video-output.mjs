import { execFile } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const suffix = process.platform === "win32" ? ".exe" : "";

export function mediaTool(name) {
  const relative = name === "ffmpeg" ? `ffmpeg-static/ffmpeg${suffix}`
    : `ffprobe-static/bin/${process.platform}/${process.arch}/ffprobe${suffix}`;
  const base = fileURLToPath(new URL(`../../integrations/67js/node_modules/${relative}`, import.meta.url));
  const local = fileURLToPath(new URL(`../../work/tools/media/${name}${suffix}`, import.meta.url));
  return process.env[`DIRECTOR_${name.toUpperCase()}`] || [base, local].find(path => existsSync(path)) || name;
}

export function artifactStat(path) {
  try { return lstatSync(path); } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function invoke(name, args, timeout = 15 * 60_000) {
  try {
    return await exec(mediaTool(name), args, { windowsHide: true, timeout, maxBuffer: 1024 * 1024 });
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`缺少本机 ${name}，无法验证视频产物`);
    throw new Error(`${name} 无法验证视频：${String(error.stderr || error.message).trim().slice(0, 400)}`);
  }
}

// Additional checks for automatic workbench playback. Preserve intentional fades as review notes.
export async function playbackChecks(path,media) {
  const {streams}=await probeStreams(path);
  const v=streams.find(s=>s.codec_type==="video"),audio=streams.filter(s=>s.codec_type==="audio");
  const mp4=/\.mp4$/i.test(path);
  if(!v || (mp4?v.codec_name!=="h264"||!["yuv420p","yuvj420p"].includes(v.pix_fmt)||audio.some(s=>s.codec_name!=="aac")
      :!["vp8","vp9","av1"].includes(v.codec_name)||audio.some(s=>!["opus","vorbis"].includes(s.codec_name))))
    throw Error("播放器兼容性检查失败，请使用 H.264 yuv420p / AAC 或 WebM VP8、VP9、AV1 / Opus、Vorbis");
  const tracks=[];
  for(const [i,s] of audio.entries()){
    let seconds=Number(s.duration);
    if(!Number.isFinite(seconds)){
      const {stdout}=await invoke("ffmpeg",["-v","error","-nostdin","-i",path,"-map","0:a:"+i,
        "-progress","pipe:1","-nostats","-f","null","-"]);
      seconds=Number([...stdout.matchAll(/^out_time_us=(\d+)/gm)].at(-1)?.[1])/1e6;
    }
    const offset=Number(s.start_time??0)-(media.start_seconds??0);
    const tolerance=Math.max(.1,2/media.fps);
    if(!(seconds>0)||!Number.isFinite(offset)||Math.abs(offset)>tolerance||Math.abs(seconds+offset-media.duration_seconds)>tolerance)
      throw Error("音画起点或结束时间不一致，音轨 "+(i+1)+" 为 "+seconds+" 秒");
    tracks.push({codec:s.codec_name,seconds,offset});
  }
  const {stderr}=await invoke("ffmpeg",["-v","info","-nostdin","-nostats","-i",path,"-map","0:v:0","-an",
    "-vf","scale=160:-2,blackdetect=d=0:pix_th=0.06:pic_th=0.99","-f","null","-"]);
  const black=[...stderr.matchAll(/black_start:([\d.]+) black_end:([\d.]+) black_duration:([\d.]+)/g)]
    .map(m=>({start:Number(m[1]),end:Number(m[2]),seconds:Number(m[3])}));
  if(black.some(b=>b.start<=.001 && b.end>=media.duration_seconds-1.01/media.fps))
    throw Error("检测到整片黑屏，请核对渲染结果");
  return {codec:v.codec_name,tracks,black,review:black.filter(b=>b.seconds>=.25)};
}

export async function probeStreams(path, timeout) {
  const {stdout,stderr} = await invoke("ffprobe", ["-v","error","-show_entries",
    "stream=codec_type,codec_name,profile,level,pix_fmt,width,height,time_base,avg_frame_rate,nb_frames,start_time,duration,field_order,sample_aspect_ratio,color_space,color_transfer,color_primaries,color_range:format=duration","-of","json",path], timeout);
  if (stderr.trim()) throw new Error("媒体规格无法核对");
  return JSON.parse(stdout);
}

export const runFfmpeg = args => invoke("ffmpeg",args);
export const isVideoOutput = path => /\.(mp4|webm|mov|m4v|mkv|avi|ogv)$/i.test(path);

export async function ffmpegVersion() {
  const { stdout } = await invoke("ffmpeg", ["-version"]);
  return stdout.match(/^ffmpeg version n?(\d+(?:\.\d+)+)/)?.[1] ?? null;
}

export async function verifyVideoOutput(path, expected) {
  if (!artifactStat(path)?.isFile()) throw new Error("预期视频不是本机文件");
  const { stdout, stderr } = await invoke("ffprobe", ["-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=width,height,avg_frame_rate,duration,start_time:format=duration", "-of", "json", path]);
  if (stderr.trim()) throw new Error(`视频探测报告错误：${stderr.trim().slice(0, 320)}`);
  const report = JSON.parse(stdout);
  const stream = report.streams?.[0];
  const [num, den] = (stream?.avg_frame_rate ?? "").split("/").map(Number);
  const declaredFps = num / den;
  const streamDuration = Number(stream?.duration);
  const duration_seconds = Number.isFinite(streamDuration) && streamDuration > 0 ? streamDuration : Number(report.format?.duration);
  const width = stream?.width, height = stream?.height;
  if (!(width > 0 && height > 0 && Number.isFinite(duration_seconds) && duration_seconds > 0))
    throw new Error("无法核实视频尺寸或时长");
  // One strict decode of the primary video and all audio. Passthrough prevents
  // frame-rate conversion from inserting or dropping frames before counting.
  // At most a few progress records under the invocation timeout.
  const { stdout: progress } = await invoke("ffmpeg", ["-nostdin", "-v", "error", "-xerror",
    "-err_detect", "explode", "-i", path, "-map", "0:v:0", "-map", "0:a?",
    "-fps_mode", "passthrough", "-nostats", "-stats_period", "3600", "-progress", "pipe:1", "-f", "null", "-"]);
  const reports = progress.trim().split(/^progress=(?:continue|end)\r?$/m);
  const finalReport = /(?:^|\n)progress=end\s*$/.test(progress) ? reports.at(-2) : "";
  const frames = Number(finalReport?.match(/^frame= *([0-9]+)\r?$/m)?.[1]);
  if (!Number.isSafeInteger(frames) || frames <= 0) throw new Error("无法核实完整解码后的帧数");
  const fps = Number.isFinite(declaredFps) && declaredFps > 0 ? declaredFps : frames / duration_seconds;
  if (expected && (width !== expected.width || height !== expected.height || declaredFps !== expected.fps || frames !== expected.frames ||
      Math.abs(duration_seconds - expected.frames / expected.fps) > 0.002)) {
    throw new Error(`视频规格不符合预期：实际 ${width}×${height} / ${fps} fps / ${frames} 帧 / ${duration_seconds} 秒`);
  }
  const start = Number.parseFloat(stream.start_time);
  return { width, height, fps, frames, duration_seconds, start_seconds: Number.isFinite(start) ? start : null };
}

/** Fingerprint decoded samples separately from their placement on the timeline. */
export async function fingerprintAudio(path, videoStart) {
  const { stdout } = await invoke("ffprobe", ["-v", "error", "-select_streams", "a",
    "-show_entries", "stream=sample_rate,channels,channel_layout,start_time", "-of", "json", path]);
  const streams = JSON.parse(stdout).streams ?? [];
  const result = [];
  for (let i = 0; i < streams.length; i++) {
    const stream = streams[i];
    const { stdout: hashReport } = await invoke("ffmpeg", ["-nostdin", "-v", "error", "-xerror", "-i", path,
      "-map", `0:a:${i}`, "-c:a", "pcm_s32le", "-f", "hash", "-hash", "sha256", "-"]);
    const hash = hashReport.trim().match(/^SHA256=([a-f0-9]{64})$/)?.[1];
    if (!hash) throw new Error("未能读取解码音轨哈希");
    const start = Number.parseFloat(stream.start_time);
    result.push({ sha256: hash, offset_from_video_seconds: Number.isFinite(start) && Number.isFinite(videoStart) ? start - videoStart : null,
      sample_rate: Number(stream.sample_rate) || null, channels: Number(stream.channels) || null,
      layout: stream.channel_layout ?? null });
  }
  return result;
}

// Share an exact-byte decode across publication, completion and human acceptance
// in one server process. Cache metadata only, never trust a client receipt.
const deliveryInspections = new Map();
export function inspectDeliveryVideo(path, sha256) {
  const key = JSON.stringify([path, sha256]);
  if (deliveryInspections.has(key)) return deliveryInspections.get(key);
  const pending = verifyVideoOutput(path).catch(error => {
    if (deliveryInspections.get(key) === pending) deliveryInspections.delete(key);
    throw error;
  });
  deliveryInspections.set(key, pending);
  if (deliveryInspections.size > 16) deliveryInspections.delete(deliveryInspections.keys().next().value);
  return pending;
}

export function assertFrozenVideoCoverage(pack, media) {
  if (!Array.isArray(pack?.scenes) || !pack.scenes.length) return;
  const fps = pack.fps ?? 30;
  const frames = pack.scenes.reduce((total, scene) => total + scene.dur, 0);
  const expected = frames * media.fps / fps;
  if (!Number.isSafeInteger(fps) || fps <= 0 || !pack.scenes.every(scene => Number.isSafeInteger(scene.dur) && scene.dur > 0) ||
    !Number.isSafeInteger(expected) || media.frames !== expected ||
    Math.abs(media.duration_seconds - frames / fps) > 0.002 || Math.abs(media.start_seconds ?? Infinity) > 0.002)
    throw new Error(`冻结时间轴帧数对账失败：预期 ${frames} 帧 / ${fps} fps（按输出帧率应为 ${expected} 帧），实测 ${media.frames} 帧 / ${media.fps} fps / ${media.duration_seconds} 秒。`);
}
