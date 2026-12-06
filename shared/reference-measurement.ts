import { z } from "zod";

const ms = z.number().int().min(0).max(86_400_000);
const px = z.number().int().min(1).max(16_384);
export const referenceVideoRef = z.string().max(500)
  .regex(/^deliverables\/(?:[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\.(mp4|webm)$/iu);
const sha = z.string().regex(/^[0-9a-f]{64}$/);
export const referenceSamples = z.strictObject({
  opening: z.strictObject({ start_ms: ms, settled_ms: ms }).refine(x => x.settled_ms > x.start_ms, "停稳须晚于开始").optional(),
  expanded: z.strictObject({ at_ms: ms, width_px: px, canvas_width_px: px })
    .refine(x => x.width_px <= x.canvas_width_px, "主体宽度不能超过画面宽度").optional(),
  playback: z.strictObject({
    before: z.strictObject({ at_ms: ms, position_ms: ms }),
    after: z.strictObject({ at_ms: ms, position_ms: ms }),
  }).refine(x => x.after.at_ms > x.before.at_ms, "收起后取样须晚于收起前").optional(),
});
export const referenceMeasurementSchema = z.strictObject({
  version: z.literal(1),
  ref: referenceVideoRef,
  sha256: sha,
  samples: referenceSamples,
  tolerances: z.strictObject({
    opening_ms: z.number().int().min(0).max(5000),
    width_pp: z.number().min(0).max(50),
    playback_ms: z.number().int().min(0).max(5000),
  }),
}).refine(x => !!(x.samples.opening || x.samples.expanded || x.samples.playback), "至少标记一个实际可读的参考指标");

export const referenceObservationsSchema = z.array(z.strictObject({
  contract_id: z.string().uuid(),
  output_ref: referenceVideoRef,
  sha256: sha,
  samples: referenceSamples,
})).max(12).refine(items => new Set(items.map(item => item.contract_id)).size === items.length, "同一契约本批只测一次");
export type ReferenceMeasurement = z.infer<typeof referenceMeasurementSchema>;
export type ReferenceSamples = z.infer<typeof referenceSamples>;

export function validateReferenceSamples(samples: ReferenceSamples, media: { duration_seconds: number; width: number }) {
  const { opening, expanded, playback } = samples;
  const bounds = [opening?.start_ms, opening?.settled_ms, expanded?.at_ms, playback?.before.at_ms, playback?.after.at_ms];
  if (bounds.some(value => value !== undefined && value >= media.duration_seconds * 1000)) throw new Error("实测取样时间超出视频范围");
  if (expanded && expanded.canvas_width_px !== media.width) throw new Error("实测画面宽度与视频不符");
}

export function measureReferenceSamples({ opening, expanded, playback }: ReferenceSamples) {
  return {
    opening_ms: opening ? opening.settled_ms - opening.start_ms : null,
    width_pct: expanded ? expanded.width_px * 100 / expanded.canvas_width_px : null,
    playback: playback ? {
      elapsed_ms: playback.after.at_ms - playback.before.at_ms,
      advanced_ms: playback.after.position_ms - playback.before.position_ms,
      drift_ms: Math.abs((playback.after.position_ms - playback.before.position_ms) - (playback.after.at_ms - playback.before.at_ms)),
    } : null,
  };
}

export function compareReferenceMeasurements(reference: ReferenceMeasurement, actual?: ReferenceSamples) {
  const expected = measureReferenceSamples(reference.samples);
  const observed = measureReferenceSamples(actual ?? {});
  const evaluate = (label: string, unit: string, target: number | null, value: number | null, tolerance: number, maximum = false, advanced = true) => {
    const result = target === null || value === null ? "manual"
      : advanced && (maximum ? value <= target + tolerance : Math.abs(value - target) <= tolerance + 1e-9) ? "pass" : "fail";
    return { label, unit, target, actual: value, tolerance, rule: maximum ? "at-most-reference-plus-tolerance" : "within-tolerance", result } as const;
  };
  return [
    evaluate("展开耗时", "ms", expected.opening_ms, observed.opening_ms, reference.tolerances.opening_ms),
    evaluate("展开主体宽度", "%", expected.width_pct, observed.width_pct, reference.tolerances.width_pp),
    evaluate("收起前后播放漂移", "ms", expected.playback && expected.playback.advanced_ms > 0 ? expected.playback.drift_ms : null,
      observed.playback?.drift_ms ?? null, reference.tolerances.playback_ms, true, (observed.playback?.advanced_ms ?? 0) > 0),
  ];
}
