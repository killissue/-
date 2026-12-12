import { isVideoOutput } from "../../../../scripts/lib/video-output.mjs";
import { fixedRegionSchema, type FixedRegion } from "../../../../shared/style-observation";
import { inspectFixedWindow } from "./style-observation";
import { renderFileHash } from "./render-relations";
import type { RunBatch } from "./run";

export const regionCheck = "固定区域 · 逐帧连续性";

export function frozenRegion(raw: string) {
  const region = JSON.parse(raw)?.fixed_region;
  return region === undefined ? undefined : fixedRegionSchema.parse(region);
}

export function singleMovie(outputs: RunBatch["outputs"]) {
  const videos = outputs.filter(output => isVideoOutput(output.ref));
  if (videos.length !== 1) throw Error("固定区域检查需要唯一一份完整视频");
  return videos[0]!.ref;
}

// Include the rule parameters so a receipt for a different window cannot be reused.
export function regionBinding(fixed: FixedRegion, hash: string) {
  return `SHA-256 ${hash} · 帧 [${fixed.first_frame},${fixed.end_frame}) · 区域 ${fixed.roi.join(",")} · `;
}

export async function measureRegion(path: string, ref: string, fixed: FixedRegion) {
  const hash = await renderFileHash(path);
  const region = await inspectFixedWindow(path, fixed);
  if (await renderFileHash(path) !== hash) throw Error("固定区域检查时视频发生变化，请重新提交");
  const detail = region.changed_frames
    ? `${region.changed_frames} 帧大面积变化，先核对第 ${region.first_changed.join("、")} 帧`
    : "未发现大面积变化";
  return {check:regionCheck, result:region.changed_frames ? "fail" as const : "pass" as const,
    note:regionBinding(fixed, hash) + detail, evidence:ref};
}
