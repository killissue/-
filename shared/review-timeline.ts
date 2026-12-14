export type Scene = {
  id: string;
  title: string;
  start: number;
  dur: number;
  moments: Record<string, number>;
};
export type Timeline = { fps: number; scenes: Scene[]; total: number; editable?: number };

export const finalReviewBatchId = "final";

type ReviewOutput = { label: string; ref: string };

export function finalOnlyReviewOutputs(batches: readonly { outputs: readonly ReviewOutput[] }[], finalOutputs: readonly ReviewOutput[]) {
  const references = new Set(batches.flatMap(batch => batch.outputs.map(output => output.ref)));
  return finalOutputs.filter(output => !references.has(output.ref));
}

export function parseTimeline(json: string): Timeline {
  try {
    const value = JSON.parse(json) as {
      fps?: number;
      sketch_editable_frames?: number;
      scenes?: {
        id?: string;
        title?: string;
        dur?: number;
        moments?: Record<string, unknown>;
      }[];
    };
    const fps = value.fps && value.fps > 0 ? value.fps : 30;
    let total = 0;
    const scenes = (value.scenes ?? []).map((s, index) => {
      const scene = {
        id: s.id || `scene-${index + 1}`,
        title: s.title || s.id || `场景 ${index + 1}`,
        start: total,
        dur: Math.max(0, Math.trunc(s.dur ?? 0)),
        moments: Object.fromEntries(
          Object.entries(s.moments ?? {}).filter(
            (entry): entry is [string, number] => typeof entry[1] === "number",
          ),
        ),
      };
      total += scene.dur;
      return scene;
    });
    const editable = value.sketch_editable_frames;
    return { fps, scenes, total, ...(Number.isInteger(editable) && editable! > total && editable! <= 14400 ? { editable } : {}) };
  } catch {
    return { fps: 30, scenes: [], total: 0 };
  }
}

export function clampFrame(frame: number, total: number) {
  return Math.min(Math.max(0, total - 1), Math.max(0, Math.round(frame)));
}

export function addressFrame(
  address: string,
  timeline: Timeline,
): number | null {
  // Match review form addresses accepted by resolveMomentAddress.
  const absolute = /^f(\d+)$/.exec(address);
  const seconds = /^(\d+(?:\.\d+)?)s$/.exec(address);
  if (absolute || seconds) {
    const frame = absolute ? Number(absolute[1]) : Math.round(Number(seconds?.[1]) * timeline.fps);
    return frame < timeline.total ? frame : null;
  }
  for (const scene of timeline.scenes) {
    if (address === scene.id) return scene.start;
    if (!address.startsWith(`${scene.id}.`)) continue;
    const rest = address.slice(scene.id.length + 1);
    // 命名事件优先，避免名称结尾恰有 +数字 时被错误拆成偏移。
    if (scene.moments[rest] !== undefined)
      return scene.start + scene.moments[rest]!;
    const match = /^(.*?)([+-]\d+)?$/.exec(rest);
    const name = match?.[1] ?? rest;
    const offset = Number(match?.[2] || 0);
    const local =
      scene.moments[name] ??
      (name === "start"
        ? 0
        : name === "end"
          ? Math.max(0, scene.dur - 1)
          : name === "mid"
            ? Math.floor(scene.dur / 2)
            : undefined);
    if (local !== undefined) return scene.start + local + offset;
  }
  return null;
}

export function frameAddress(frame: number, timeline: Timeline): string {
  const scene =
    timeline.scenes.find((s) => frame >= s.start && frame < s.start + s.dur) ??
    timeline.scenes.at(-1);
  if (!scene) return `${frame}f`;
  const local = frame - scene.start;
  const event = Object.entries(scene.moments).sort(
    (a, b) => Math.abs(a[1] - local) - Math.abs(b[1] - local),
  )[0] ?? ["start", 0];
  const offset = local - Number(event[1]);
  return `${scene.id}.${event[0]}${offset ? `${offset > 0 ? "+" : ""}${offset}` : ""}`;
}

export function coverSpan(
  cover: string,
  timeline: Timeline,
): { start: number; end: number } | null {
  const scene = timeline.scenes.find((s) => s.id === cover);
  if (scene) return { start: scene.start, end: scene.start + scene.dur };
  const frame = addressFrame(cover, timeline);
  return frame === null ? null : { start: frame, end: frame + 1 };
}

/** Range shared by precise whole-frame and listening notes. Sparse cuts have no reliable offset. */
export function contiguousReviewSpan(timeline:Timeline, batch:{covers:string[];full_timeline?:true}, measuredEnd=0) {
  const total=Math.max(timeline.total,measuredEnd);
  if (batch.full_timeline || !batch.covers.length) return {start:0,end:total};
  const spans=batch.covers.map(cover=>coverSpan(cover,timeline));
  if (spans.some(s=>!s)) return null;
  const ordered=spans.flatMap(s=>s?[s]:[]).sort((a,b)=>a.start-b.start);
  const start=ordered[0]!.start;
  let end=start;
  for (const span of ordered) {
    if (span.start>end || span.start<0 || span.end>total || span.start>=span.end) return null;
    end=Math.max(end,span.end);
  }
  return {start,end};
}

export function locateWholeFrame(address:string, timeline:Timeline,
  batch:{covers:string[];full_timeline?:true}, measuredEnd=0) {
  if(!address.includes(".")) return null; // Scene-level notes are not an exact frame.
  const frame=addressFrame(address,timeline), span=contiguousReviewSpan(timeline,batch,measuredEnd);
  return span && frame!==null && Number.isSafeInteger(frame) && frame>=span.start && frame<span.end
    ? {kind:"frame" as const,frame,media_time:(frame-span.start)/timeline.fps} : null;
}
