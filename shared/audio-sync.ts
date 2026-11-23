import { z } from "zod";

const localPath = /^deliverables\/(?:[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u;
const output = (suffix: RegExp) => z.string().max(600).refine(ref => localPath.test(ref) && suffix.test(ref), "请选择对应批次的本地交付文件");
const frame = z.number().int().min(0).max(10_000_000);
const cue = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/i),
  label: z.string().trim().min(1).max(120),
  anchor: z.enum(["onset", "peak"]),
  planned_frame: frame,
  measured_ms: z.number().int().min(0).max(86_400_000).nullable(),
  preview_ref: output(/\.(wav|m4a|mp3|ogg|opus)$/i).optional(),
});

export const audioSyncSchema = z.object({
  version: z.literal(1),
  asset_ref: output(/\.(mp4|webm|mov|m4v|ogv)$/i),
  evidence_ref: output(/\.json$/i),
  fps: z.number().int().min(1).max(120),
  media_start_frame: frame,
  media_frames: frame.min(1),
  cues: z.array(cue).min(1).max(40),
}).refine(report => {
  const { cues, media_start_frame: start, media_frames: frames, fps } = report;
  return new Set(cues.map(item => item.id)).size === cues.length && cues.every(item =>
    item.planned_frame >= start && item.planned_frame < start + frames &&
    (item.measured_ms === null ? !item.preview_ref : item.measured_ms * fps < frames * 1000));
}, "声画标记不能重复，计划帧和实测时刻必须在视频覆盖范围内");

export type AudioSyncReport = z.infer<typeof audioSyncSchema>;
export type AudioSyncCue = AudioSyncReport["cues"][number];

export function audioSyncMatchesOutputs(report: AudioSyncReport, outputs: readonly { ref: string }[]) {
  const refs = new Set(outputs.map(output => output.ref));
  return refs.has(report.asset_ref) && refs.has(report.evidence_ref) &&
    report.cues.every(cue => !cue.preview_ref || refs.has(cue.preview_ref));
}

export function audioCueTiming(report: AudioSyncReport, cue: AudioSyncCue) {
  if (cue.measured_ms === null) return null;
  const actual = report.media_start_frame + cue.measured_ms * report.fps / 1000;
  const measuredFrame = Math.min(report.media_start_frame + report.media_frames - 1, Math.round(actual));
  const deltaMs = Math.round(cue.measured_ms - (cue.planned_frame - report.media_start_frame) * 1000 / report.fps);
  return { measuredFrame, deltaFrames: measuredFrame - cue.planned_frame, deltaMs };
}
