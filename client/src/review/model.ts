import { mediaFormat } from "../../../shared/media";
import { clampFrame, coverSpan, finalOnlyReviewOutputs, finalReviewBatchId, type Timeline } from "../../../shared/review-timeline";
export { addressFrame, clampFrame, coverSpan, frameAddress, parseTimeline, type Scene, type Timeline } from "../../../shared/review-timeline";
export type Batch = {
  id: string;
  note: string;
  outputs: { label: string; ref: string }[];
  covers: string[];
  responds_to: number[];
  full_timeline?: true;
  scene_assemblies?: {output:{ref:string}}[];
};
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

export function assetsFor(
  batches: Batch[],
  finalOutputs: { label: string; ref: string }[],
  timeline: Timeline,
): Asset[] {
  const finalOnly = finalOnlyReviewOutputs(batches, finalOutputs);
  const all = [
    ...batches,
    ...(finalOnly.length
      ? [
          {
            id: finalReviewBatchId,
            note: "最终交付",
            outputs: finalOnly,
            covers: [] as string[],
            responds_to: [] as number[],
            full_timeline: undefined,
            scene_assemblies: undefined,
          },
        ]
      : []),
  ];
  return all.flatMap((batch, batchIndex) =>
    batch.outputs.flatMap((output) => {
      const path = output.ref.split(/[?#]/)[0] ?? "";
      const type = mediaFormat(path)?.kind;
      if (!type) return [];
      const complete = batch.full_timeline || batch.scene_assemblies?.some(item=>item.output.ref===output.ref);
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
          start: !complete && spans.length ? Math.min(...spans.map((s) => s.start)) : 0,
          end: !complete && spans.length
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

// Standalone deliveries may have no planned scenes. Scope the measured length
// to the selected full video, without changing the frozen plan or clip bounds.
export function reviewExtent(
  timeline: Timeline, asset: Asset | null, batch: Batch | undefined, seconds: number | undefined,
) {
  if (timeline.total !== 0 || asset?.type !== "video" || asset.start !== 0 ||
      (batch && !batch.full_timeline && batch.covers.length > 0) ||
      seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return { timeline, asset };
  }
  const total = Math.ceil(seconds * timeline.fps);
  return { timeline: { ...timeline, total }, asset: { ...asset, end: total } };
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
