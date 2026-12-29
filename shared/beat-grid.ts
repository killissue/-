import { z } from "zod";
import { beatClock } from "./motion-optics.ts";

/** Recommended default beat grid for new motion-graphics plans. */
export const DEFAULT_MOTION_BPM = 120;
export const MIN_MOTION_BPM = 40;
export const MAX_MOTION_BPM = 240;
export const MIN_BPM = MIN_MOTION_BPM;
export const MAX_BPM = MAX_MOTION_BPM;
export const DEFAULT_BEATS_PER_BAR = 4;

export const motionBpmSchema = z.number().finite().min(MIN_MOTION_BPM).max(MAX_MOTION_BPM);

export function isMotionBpm(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= MIN_MOTION_BPM && value <= MAX_MOTION_BPM;
}

export function assertMotionBpm(bpm: unknown): number {
  if (typeof bpm !== "number" || !Number.isFinite(bpm) || bpm <= 0)
    throw Error("BPM 必须是有限正数");
  if (bpm < MIN_MOTION_BPM || bpm > MAX_MOTION_BPM)
    throw Error(`BPM 必须在 ${MIN_MOTION_BPM} 到 ${MAX_MOTION_BPM} 之间`);
  return bpm;
}

export function resolveMotionBpm(bpm?: number | null): number {
  return bpm == null ? DEFAULT_MOTION_BPM : assertMotionBpm(bpm);
}

function assertFps(fps: number) {
  if (!Number.isFinite(fps) || fps <= 0) throw Error("帧率必须是有限正数");
  return fps;
}

function assertBeatsPerBar(beatsPerBar: number) {
  if (!Number.isInteger(beatsPerBar) || beatsPerBar < 1 || beatsPerBar > 12)
    throw Error("每小节拍数必须是 1 到 12 的整数");
  return beatsPerBar;
}

function assertFinite(value: number, label: string) {
  if (!Number.isFinite(value)) throw Error(`${label}必须有限`);
  return value;
}

/** Seconds per beat. 120 BPM yields exactly 0.5. */
export function beatDurationSec(bpm: number = DEFAULT_MOTION_BPM): number {
  return 60 / assertMotionBpm(bpm);
}

/** Seconds per bar in the given meter. 120 BPM 4/4 yields exactly 2.0. */
export function barDurationSec(bpm: number = DEFAULT_MOTION_BPM, beatsPerBar: number = DEFAULT_BEATS_PER_BAR): number {
  return beatDurationSec(bpm) * assertBeatsPerBar(beatsPerBar);
}

export function beatToSeconds(beat: number, bpm: number = DEFAULT_MOTION_BPM, originSec = 0): number {
  return assertFinite(originSec, "拍点偏移") + assertFinite(beat, "拍位") * beatDurationSec(bpm);
}

export function secondsToBeat(seconds: number, bpm: number = DEFAULT_MOTION_BPM, originSec = 0): number {
  return (assertFinite(seconds, "时间") - assertFinite(originSec, "拍点偏移")) / beatDurationSec(bpm);
}

/** Frame index of a beat. 120 BPM lands on 12 / 15 / 30 at 24 / 30 / 60 fps. */
export function beatToFrame(beat: number, fps: number, bpm: number = DEFAULT_MOTION_BPM, origin = 0): number {
  assertMotionBpm(bpm);
  assertFps(fps);
  assertFinite(beat, "拍位");
  assertFinite(origin, "拍点偏移");
  return beatClock(fps, bpm, origin).frameAt(beat);
}

export function frameToBeat(frame: number, fps: number, bpm: number = DEFAULT_MOTION_BPM, origin = 0): number {
  assertMotionBpm(bpm);
  assertFps(fps);
  assertFinite(frame, "帧号");
  assertFinite(origin, "拍点偏移");
  return beatClock(fps, bpm, origin).beatAt(frame);
}

export function nearestBeatIndex(seconds: number, bpm: number = DEFAULT_MOTION_BPM, originSec = 0): number {
  return Math.round(secondsToBeat(seconds, bpm, originSec));
}

/** Snap a key semantic event onto the nearest beat. Does not rewrite micro-motion. */
export function snapKeyEventToBeat(seconds: number, bpm: number = DEFAULT_MOTION_BPM, originSec = 0): number {
  return beatToSeconds(nearestBeatIndex(seconds, bpm, originSec), bpm, originSec);
}

export function snapKeyEventToBar(
  seconds: number,
  bpm: number = DEFAULT_MOTION_BPM,
  beatsPerBar: number = DEFAULT_BEATS_PER_BAR,
  originSec = 0,
): number {
  const bar = barDurationSec(bpm, beatsPerBar);
  const origin = assertFinite(originSec, "拍点偏移");
  const time = assertFinite(seconds, "时间");
  return origin + Math.round((time - origin) / bar) * bar;
}

/** Align a planned duration to whole bars, keeping at least one bar. */
export function alignDurationToBars(
  durationSec: number,
  bpm: number = DEFAULT_MOTION_BPM,
  beatsPerBar: number = DEFAULT_BEATS_PER_BAR,
): number {
  const bar = barDurationSec(bpm, beatsPerBar);
  const duration = assertFinite(durationSec, "时长");
  if (duration <= 0) throw Error("时长必须为正");
  return Math.max(1, Math.round(duration / bar)) * bar;
}

export function audioVisualErrorFrames(seconds: number, fps: number, bpm: number = DEFAULT_MOTION_BPM, origin = 0): number {
  const frame = Math.round(beatToFrame(secondsToBeat(seconds, bpm, origin / assertFps(fps)), fps, bpm, origin));
  return Math.abs(frame / fps - seconds) * fps;
}

export type BeatTick = { beat: number; time: number; bar: boolean };

export function beatGridTicks(
  durationSec: number,
  bpm: number = DEFAULT_MOTION_BPM,
  options: { beatsPerBar?: number; originSec?: number; maxTicks?: number } = {},
): BeatTick[] {
  const duration = assertFinite(durationSec, "时长");
  if (duration < 0) throw Error("时长不可为负");
  const beatsPerBar = assertBeatsPerBar(options.beatsPerBar ?? DEFAULT_BEATS_PER_BAR);
  const origin = options.originSec ?? 0;
  const beat = beatDurationSec(bpm);
  const maxTicks = options.maxTicks ?? 240;
  if (!Number.isInteger(maxTicks) || maxTicks < 1) throw Error("拍点数量上限无效");
  const first = Math.ceil((0 - origin) / beat - 1e-10);
  const last = Math.floor((duration - origin) / beat + 1e-10);
  const count = Math.max(0, last - first + 1);
  const stride = count > maxTicks ? beatsPerBar : 1;
  const ticks: BeatTick[] = [];
  for (let n = first; n <= last; n += stride) {
    const time = origin + n * beat;
    if (time < -1e-9 || time > duration + 1e-9) continue;
    ticks.push({ beat: n, time: Math.min(duration, Math.max(0, time)), bar: n % beatsPerBar === 0 });
  }
  return ticks;
}
