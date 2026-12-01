import { stat } from "node:fs/promises";
import { refPath } from "../../scripts/review-revision.mjs";
import { probeStreams } from "../../scripts/lib/video-output.mjs";

// Metadata only. Do not decode a legacy film just to switch timeline views.
type AudioInfo={has_audio:boolean;duration_seconds:number|null};
const cached = new Map<string,Promise<AudioInfo>>();
export async function reviewVideoAudioInfo(ref:string) {
  if (!/\.(mp4|webm|mov|m4v|ogv)$/i.test(ref)) throw new Error("该批次产物不是视频");
  const path=await refPath(ref,"source");
  const info=await stat(path);
  const key=JSON.stringify([path,info.size,info.mtimeMs,info.ctimeMs]);
  const existing=cached.get(key);
  if (existing) return existing;
  const work=probeStreams(path).then(report=>{
    const video=Array.isArray(report.streams) ? report.streams.find((stream:{codec_type:string})=>stream.codec_type==="video") : undefined;
    if(!video) throw new Error("无法读取成片音轨");
    const duration=Number(video.duration ?? report.format?.duration);
    return {has_audio:report.streams.some((stream:{codec_type:string})=>stream.codec_type==="audio"),
      duration_seconds:Number.isFinite(duration) && duration>0 ? duration : null};
  }).catch(error=>{cached.delete(key);throw error});
  cached.set(key,work);
  if (cached.size>64) cached.delete(cached.keys().next().value!);
  return work;
}
