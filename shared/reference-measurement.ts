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
const legacyTolerances = z.strictObject({
  opening_ms: z.number().int().min(0).max(5000),
  width_pp: z.number().min(0).max(50),
  playback_ms: z.number().int().min(0).max(5000),
});
const hasLegacySamples = (x: {samples: z.infer<typeof referenceSamples>}) =>
  !!(x.samples.opening || x.samples.expanded || x.samples.playback);
const referenceBase = {ref: referenceVideoRef, sha256: sha, samples: referenceSamples, tolerances: legacyTolerances};
const roi = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().gt(0).max(1), z.number().gt(0).max(1)])
  .refine(([x,y,w,h]) => x+w<=1+1e-9 && y+h<=1+1e-9, "取样区域须位于画面内");
export const visualCalibrationSchema = z.strictObject({
  reference_start_ms: ms,
  duration_ms: z.number().int().min(250).max(20_000),
  sample_count: z.number().int().min(2).max(12),
  roi,
  // All tolerances are percentage points of the fixed 0–100 display-RGB ruler.
  tolerances_pp: z.strictObject({
    mean_luminance: z.number().min(0).max(100).optional(),
    dark_ratio: z.number().min(0).max(100).optional(),
    pure_black_ratio: z.number().min(0).max(100).optional(),
    // 色值量尺（design-dna 借鉴）：ΔE 均值/最大值与覆盖率漂移上限
    mean_delta_e: z.number().min(0).max(100).optional(),
    max_delta_e: z.number().min(0).max(100).optional(),
    coverage_drift: z.number().min(0).max(1).optional(),
  }).refine(x => Object.values(x).some(v=>v!==undefined), "至少选择一个视觉度量"),
});
export const referenceMeasurementSchema = z.discriminatedUnion("version", [
  z.strictObject({ version:z.literal(1), ...referenceBase })
    .refine(hasLegacySamples, "至少标记一个实际可读的参考指标"),
  z.strictObject({ version:z.literal(2), ...referenceBase, visual:visualCalibrationSchema }),
]);
export const referenceObservationsSchema = z.array(z.strictObject({
  contract_id: z.string().uuid(),
  output_ref: referenceVideoRef,
  sha256: sha,
  samples: referenceSamples,
  // Explicit matched output window. Never compare a short sample to the full reference.
  visual_start_ms: ms.optional(),
})).max(12).refine(items => new Set(items.map(item => item.contract_id)).size === items.length, "同一契约本批只测一次");
export const frozenReferenceSchema = z.object({
  id: z.string().uuid(), segment_id: z.string(), scope:z.string(),
  reference_scene_slug:z.string().nullable().optional(), reference_measurement:referenceMeasurementSchema,
});
export function frozenReferences(pack?:string) {
  const value=JSON.parse(pack || "{}");
  const contracts: unknown = value?.designContracts;
  if (!Array.isArray(contracts)) return [];
  return contracts.filter(item=>item && Object.hasOwn(item,"reference_measurement")).map(item=>frozenReferenceSchema.parse(item));
}
export const referenceCheckPrefix = "参考实测 · ";
export const referenceEvidenceSchema = z.array(z.strictObject({
  contract_id:z.string().uuid(), report_ref:z.string(), report_sha256:sha,
  output:z.strictObject({ref:referenceVideoRef,sha256:sha}).nullable(),
  check:z.string(), result:z.enum(["pass","fail","manual"]),
  visual_summary:z.object({status:z.enum(["measured","missing","incomparable","unavailable"]),
    deltas_pp:z.array(z.object({metric:z.string(),delta:z.number(),tolerance:z.number(),result:z.enum(["within","outside"])})).max(3).optional(),
    reason:z.string().optional()}).optional(),
})).max(12);
export type VisualCalibration = z.infer<typeof visualCalibrationSchema>;
export type ReferenceObservation = z.infer<typeof referenceObservationsSchema>[number];
export type FrozenReference = z.infer<typeof frozenReferenceSchema>;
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
    return { label, unit, target, actual: value, delta:target===null||value===null?null:value-target, tolerance, rule: maximum ? "at-most-reference-plus-tolerance" : "within-tolerance", result } as const;
  };
  return [
    evaluate("展开耗时", "ms", expected.opening_ms, observed.opening_ms, reference.tolerances.opening_ms),
    evaluate("展开主体宽度", "%", expected.width_pct, observed.width_pct, reference.tolerances.width_pp),
    evaluate("收起前后播放漂移", "ms", expected.playback && expected.playback.advanced_ms > 0 ? expected.playback.drift_ms : null,
      observed.playback?.drift_ms ?? null, reference.tolerances.playback_ms, true, (observed.playback?.advanced_ms ?? 0) > 0),
  ];
}
