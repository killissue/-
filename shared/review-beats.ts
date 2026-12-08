import { z } from "zod";
import { assemblyDigest, assemblyVideoRef } from "./scene-assembly.mjs";
import { contiguousReviewSpan, type Timeline } from "./review-timeline";

const frame = z.number().int().nonnegative().max(10_000_000);
const beat = z.object({
  scene_id: z.string().min(1).max(160),
  key: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  words: z.string().trim().min(1).max(120),
  picture: z.string().trim().min(1).max(120),
  criterion: z.string().trim().min(1).max(240),
  voice_frame: frame,
  picture_frame: frame,
  expected_offset_frames: z.number().int().min(-600).max(600).default(0),
  tolerance_frames: z.number().int().min(0).max(120).default(0),
}).strict();

export const narrationBeatsSchema = z.object({
  ref: assemblyVideoRef, sha256: assemblyDigest,
  beats: z.array(beat).min(1).max(24),
}).strict().refine(value => new Set(value.beats.map(beatKey)).size === value.beats.length, "同一场景不能重复登记同一声画节拍");

export type NarrationBeats = z.infer<typeof narrationBeatsSchema>;
export type NarrationBeat = NarrationBeats["beats"][number];
export type BeatRow = { beat: NarrationBeat; current: boolean };
type Coverage = { covers: string[]; full_timeline?: true };
type Batch = Coverage & { id: string; outputs: readonly {ref:string}[]; narration_beats?: NarrationBeats };

function beatKey(beat: {scene_id: string; key: string}): string { return JSON.stringify([beat.scene_id, beat.key]); }

export function compareBeat(beat: NarrationBeat) {
  const offset = beat.picture_frame - beat.voice_frame;
  return { offset, within: Math.abs(offset - beat.expected_offset_frames) <= beat.tolerance_frames };
}

export function checkBeatCoverage(receipt: NarrationBeats, timeline: Timeline, batch: Coverage, video: {
  duration: number; hasAudio: boolean; audioStart: number; audioEnd: number; videoStart: number;
}) {
  const span = contiguousReviewSpan(timeline, batch);
  if (!span || !video.hasAudio || !Number.isFinite(video.duration) || video.duration <= 0 || Math.abs(video.videoStart) > 0.5 / timeline.fps)
    throw new Error("声画节拍须指向同一批次有旁白、时间连续且起点明确的成片");
  // Start mapping is ambiguous for a truncated prefix sold as a complete different coverage.
  if (Math.abs(video.duration * timeline.fps - (span.end - span.start)) > 1)
    throw new Error("声画节拍的视频时长与冻结覆盖不符");
  for (const beat of receipt.beats) {
    const scene = timeline.scenes.find(scene => scene.id === beat.scene_id);
    const inRange = (f: number) => scene && f >= scene.start && f < scene.start + scene.dur &&
      f >= span.start && f < span.end && (f-span.start)/timeline.fps < video.duration;
    if (!inRange(beat.voice_frame) || !inRange(beat.picture_frame)) throw new Error("声画节拍超出镜头或成片的实际帧范围");
    const voiceTime = (beat.voice_frame-span.start)/timeline.fps;
    if (!Number.isFinite(video.audioStart) || !Number.isFinite(video.audioEnd) ||
        voiceTime + 0.5 / timeline.fps < video.audioStart || voiceTime >= video.audioEnd)
      throw new Error("旁白标记超出成片音轨范围");
  }
}

export function beatsForVideo(batches: readonly Batch[], index: number, ref: string, timeline: Timeline, full = false): BeatRow[] {
  const batch = batches[index];
  if (!batch?.outputs.some(out => out.ref === ref)) return [];
  const span = contiguousReviewSpan(timeline, full ? {...batch, full_timeline:true} : batch);
  if (!span) return [];
  const rows = new Map<string, BeatRow>();
  for (let i = index; i >= 0; i--) {
    const record = batches[i]?.narration_beats;
    if (!record || (i === index && record.ref !== ref)) continue;
    for (const beat of record.beats) {
      const scene = timeline.scenes.find(scene => scene.id === beat.scene_id);
      if (!scene || scene.start >= span.end || scene.start + scene.dur <= span.start) continue;
      const key = beatKey(beat);
      if (!rows.has(key)) rows.set(key, { beat, current: i === index });
      if (rows.size >= 24) return [...rows.values()];
    }
  }
  return [...rows.values()];
}
