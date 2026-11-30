import { mediaFormat } from "../../../shared/media";
export type Scene = {
  id: string;
  title: string;
  start: number;
  dur: number;
  moments: Record<string, number>;
};
export type Batch = {
  id: string;
  note: string;
  outputs: { label: string; ref: string }[];
  covers: string[];
  responds_to: number[];
  full_timeline?: true;
};
export type Timeline = { fps: number; scenes: Scene[]; total: number; editable?: number };
export type Asset = {
  key: string;
  batchId: string;
  batchIndex: number;
  label: string;
  ref: string;
  type: "image" | "video";
  start: number;
  end: number;
  stillFrame: number | null;
};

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

export function assetsFor(
  batches: Batch[],
  finalOutputs: { label: string; ref: string }[],
  timeline: Timeline,
): Asset[] {
  const all = [
    ...batches,
    ...(finalOutputs.length
      ? [
          {
            id: "final",
            note: "最终交付",
            outputs: finalOutputs,
            covers: [] as string[],
            responds_to: [] as number[],
            full_timeline: undefined,
          },
        ]
      : []),
  ];
  return all.flatMap((batch, batchIndex) =>
    batch.outputs.flatMap((output) => {
      const path = output.ref.split(/[?#]/)[0] ?? "";
      const type = mediaFormat(path)?.kind;
      if (!type) return [];
      const spans = batch.covers
        .map((cover) => coverSpan(cover, timeline))
        .filter((s): s is { start: number; end: number } => !!s);
      const hint = /(?:t\s*=\s*|时刻\s*)(\d+(?:\.\d+)?)\s*s/i.exec(
        output.label,
      );
      return [
        {
          key: `${batch.id}:${output.ref}`,
          batchId: batch.id,
          batchIndex,
          label: output.label,
          ref: output.ref,
          type,
          start: !batch.full_timeline && spans.length ? Math.min(...spans.map((s) => s.start)) : 0,
          end: !batch.full_timeline && spans.length
            ? Math.max(...spans.map((s) => s.end))
            : timeline.total,
          stillFrame:
            type === "image" && hint?.[1]
              ? clampFrame(Number(hint[1]) * timeline.fps, timeline.total)
              : null,
        },
      ];
    }),
  );
}

export function mediaHref(reference: string, origin: string): string | null {
  const local = reference
    .replace(/^(?:~|\/home\/hatch)?\/workspace\/creative-harness\//, "")
    .replace(/^\.\//, "");
  try {
    if (/^https?:\/\//i.test(local)) return new URL(local).href;
    const known = ["viz3d-run/", "deliverables/"];
    if (!known.some((prefix) => local.startsWith(prefix))) return null;
    const url = new URL(`/${local}`, origin);
    return url.origin === new URL(origin).origin ? url.href : null;
  } catch {
    return null;
  }
}

export function timecode(frame: number, fps: number) {
  const rate = Math.max(1, Math.round(fps));
  return [
    Math.floor(frame / rate / 3600),
    Math.floor(frame / rate / 60) % 60,
    Math.floor(frame / rate) % 60,
    frame % rate,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

export function containedRect(
  width: number,
  height: number,
  mediaWidth: number,
  mediaHeight: number,
) {
  const scale = Math.min(
    width / Math.max(1, mediaWidth),
    height / Math.max(1, mediaHeight),
  );
  const w = mediaWidth * scale;
  const h = mediaHeight * scale;
  return { left: (width - w) / 2, top: (height - h) / 2, width: w, height: h };
}

export function pointOnMedia(
  x: number,
  y: number,
  rect: { left: number; top: number; width: number; height: number },
) {
  if (
    rect.width <= 0 ||
    rect.height <= 0 ||
    x < rect.left ||
    y < rect.top ||
    x > rect.left + rect.width ||
    y > rect.top + rect.height
  )
    return null;
  return { x: (x - rect.left) / rect.width, y: (y - rect.top) / rect.height };
}
