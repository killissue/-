import { stat } from "node:fs/promises";
import { refPath } from "../../scripts/review-revision.mjs";
import { probeStreams } from "../../scripts/lib/video-output.mjs";

// Metadata only. Do not decode a legacy film just to switch timeline views.
const cached = new Map<string, Promise<boolean>>();
export async function reviewVideoHasAudio(ref:string) {
  if (!/\.(mp4|webm|mov|m4v|ogv)$/i.test(ref)) throw new Error("该批次产物不是视频");
  const path=await refPath(ref,"source");
  const info=await stat(path);
  const key=JSON.stringify([path,info.size,info.mtimeMs,info.ctimeMs]);
  const existing=cached.get(key);
  if (existing) return existing;
  const work=probeStreams(path).then(report=>{
    if (!Array.isArray(report.streams) || !report.streams.some((stream:{codec_type:string})=>stream.codec_type==="video"))
      throw new Error("无法读取成片音轨");
    return report.streams.some((stream:{codec_type:string})=>stream.codec_type==="audio");
  }).catch(error=>{cached.delete(key);throw error});
  cached.set(key,work);
  if (cached.size>64) cached.delete(cached.keys().next().value!);
  return work;
}
