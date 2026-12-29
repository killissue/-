import type { ProductSpec } from "./contract.ts";

export const MIN_WALL_THICKNESS_MM = 2.0;
export const MIN_BOTTOM_THICKNESS_MM = 2.0;
export const FILL_HEADSPACE_MM = 8;
export const VOLUME_TOLERANCE_RATIO = 0.08;
export const MAX_HEIGHT_TO_BASE_RATIO = 2.0;
export const MIN_BASE_TO_TOP_RATIO = 0.62;
export const MIN_HANDLE_CLEARANCE_HEIGHT_MM = 25;
export const MIN_HANDLE_CLEARANCE_WIDTH_MM = 16;
export const MIN_HANDLE_THICKNESS_MM = 6;
export const MIN_LID_FIT_CLEARANCE_MM = 0.15;
export const MAX_LID_FIT_CLEARANCE_MM = 1.5;

export type CheckSeverity = "error" | "warning" | "info";

export type VerifyCheck = {
  id: string;
  passed: boolean;
  severity: CheckSeverity;
  message: string;
  evidence?: Record<string, string | number | boolean>;
};

export type GeometricAnnotations = {
  kind: "geometric-computed";
  computed_volume_ml: number;
  target_volume_ml: number;
  volume_delta_ml: number;
  volume_delta_ratio: number;
  height_mm: number;
  top_diameter_mm: number;
  bottom_diameter_mm: number;
  wall_thickness_mm: number;
  bottom_thickness_mm: number;
  inner_top_diameter_mm: number;
  inner_bottom_diameter_mm: number;
  inner_cavity_height_mm: number;
  fill_height_mm: number;
  fill_headspace_mm: number;
  height_to_base_ratio: number;
  base_to_top_ratio: number;
  handle?: {
    clearance_height_mm: number;
    clearance_width_mm: number;
    thickness_mm: number;
  };
  lid?: {
    height_mm: number;
    fit_clearance_mm: number;
  };
};

export type RenderPreviewNote = {
  kind: "render-preview-note";
  note: string;
};

export type HomologousAnnotations = {
  source: "product-spec@1";
  geometric: GeometricAnnotations;
  render_preview: RenderPreviewNote;
};

export type ComputedCupMetrics = {
  computed_volume_ml: number;
  inner_top_radius_mm: number;
  inner_bottom_radius_mm: number;
  inner_cavity_height_mm: number;
  fill_height_mm: number;
  fill_radius_mm: number;
  height_to_base_ratio: number;
  base_to_top_ratio: number;
};

export type VerifyResult = {
  passed: boolean;
  computed: ComputedCupMetrics;
  checks: VerifyCheck[];
  annotations: HomologousAnnotations;
};

export function roundMl(value: number): number {
  return Math.round(value * 10) / 10;
}

export function roundMm(value: number): number {
  return Math.round(value * 10) / 10;
}

export function formatMl(value: number): string {
  return roundMl(value).toFixed(1);
}

export function formatMm(value: number): string {
  const rounded = roundMm(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function frustumVolumeMl(radiusA: number, radiusB: number, height: number): number {
  const mm3 = (Math.PI * height / 3) * (radiusA * radiusA + radiusA * radiusB + radiusB * radiusB);
  return mm3 / 1000;
}

function check(
  id: string,
  passed: boolean,
  message: string,
  evidence?: Record<string, string | number | boolean>,
  severity: CheckSeverity = "error",
): VerifyCheck {
  return { id, passed, severity: passed ? "info" : severity, message, evidence };
}

export function computeCupMetrics(spec: ProductSpec): ComputedCupMetrics {
  const innerTopRadius = spec.top_diameter_mm / 2 - spec.wall_thickness_mm;
  const innerBottomRadius = spec.bottom_diameter_mm / 2 - spec.wall_thickness_mm;
  const cavityHeight = spec.height_mm - spec.bottom_thickness_mm;
  const fillHeight = cavityHeight - FILL_HEADSPACE_MM;
  const t = cavityHeight > 0 ? Math.max(0, fillHeight) / cavityHeight : 0;
  const fillRadius = innerBottomRadius + (innerTopRadius - innerBottomRadius) * t;
  const volume = fillHeight > 0 && innerBottomRadius > 0 && fillRadius > 0
    ? frustumVolumeMl(innerBottomRadius, fillRadius, fillHeight)
    : 0;
  return {
    computed_volume_ml: roundMl(volume),
    inner_top_radius_mm: roundMm(innerTopRadius),
    inner_bottom_radius_mm: roundMm(innerBottomRadius),
    inner_cavity_height_mm: roundMm(cavityHeight),
    fill_height_mm: roundMm(Math.max(0, fillHeight)),
    fill_radius_mm: roundMm(fillRadius),
    height_to_base_ratio: roundMm(spec.height_mm / spec.bottom_diameter_mm),
    base_to_top_ratio: roundMm(spec.bottom_diameter_mm / spec.top_diameter_mm),
  };
}

export function verifyProductSpec(spec: ProductSpec): VerifyResult {
  const computed = computeCupMetrics(spec);
  const checks: VerifyCheck[] = [];

  const innerOk = computed.inner_top_radius_mm > 0 && computed.inner_bottom_radius_mm > 0
    && computed.inner_cavity_height_mm > FILL_HEADSPACE_MM;
  checks.push(check(
    "inner-cavity",
    innerOk,
    innerOk
      ? `内腔有效：口径内径 ${formatMm(computed.inner_top_radius_mm * 2)} mm，底内径 ${formatMm(computed.inner_bottom_radius_mm * 2)} mm`
      : "壁厚或底厚过大，内腔无法形成可灌注容积",
    {
      inner_top_radius_mm: computed.inner_top_radius_mm,
      inner_bottom_radius_mm: computed.inner_bottom_radius_mm,
      inner_cavity_height_mm: computed.inner_cavity_height_mm,
    },
  ));

  const volumeDelta = roundMl(computed.computed_volume_ml - spec.target_volume_ml);
  const volumeRatio = spec.target_volume_ml > 0
    ? Math.abs(computed.computed_volume_ml - spec.target_volume_ml) / spec.target_volume_ml
    : 1;
  const volumeOk = innerOk && volumeRatio <= VOLUME_TOLERANCE_RATIO + 1e-9;
  checks.push(check(
    "volume-tolerance",
    volumeOk,
    volumeOk
      ? `实算容积 ${formatMl(computed.computed_volume_ml)} ml，与标称 ${formatMl(spec.target_volume_ml)} ml 偏差 ${(volumeRatio * 100).toFixed(1)}%`
      : `实算容积 ${formatMl(computed.computed_volume_ml)} ml 与标称 ${formatMl(spec.target_volume_ml)} ml 偏差 ${(volumeRatio * 100).toFixed(1)}%，超出 ${(VOLUME_TOLERANCE_RATIO * 100).toFixed(0)}% 容差`,
    {
      computed_volume_ml: computed.computed_volume_ml,
      target_volume_ml: spec.target_volume_ml,
      volume_delta_ml: volumeDelta,
      volume_delta_ratio: Math.round(volumeRatio * 1000) / 1000,
      fill_headspace_mm: FILL_HEADSPACE_MM,
    },
  ));

  const wallOk = spec.wall_thickness_mm + 1e-9 >= MIN_WALL_THICKNESS_MM;
  checks.push(check(
    "min-wall-thickness",
    wallOk,
    wallOk
      ? `壁厚 ${formatMm(spec.wall_thickness_mm)} mm，达到 ${MIN_WALL_THICKNESS_MM.toFixed(1)} mm 底线`
      : `壁厚 ${formatMm(spec.wall_thickness_mm)} mm 低于 ${MIN_WALL_THICKNESS_MM.toFixed(1)} mm 底线`,
    { wall_thickness_mm: spec.wall_thickness_mm, min_mm: MIN_WALL_THICKNESS_MM },
  ));

  const bottomOk = spec.bottom_thickness_mm + 1e-9 >= MIN_BOTTOM_THICKNESS_MM;
  checks.push(check(
    "min-bottom-thickness",
    bottomOk,
    bottomOk
      ? `底厚 ${formatMm(spec.bottom_thickness_mm)} mm，达到 ${MIN_BOTTOM_THICKNESS_MM.toFixed(1)} mm 底线`
      : `底厚 ${formatMm(spec.bottom_thickness_mm)} mm 低于 ${MIN_BOTTOM_THICKNESS_MM.toFixed(1)} mm 底线`,
    { bottom_thickness_mm: spec.bottom_thickness_mm, min_mm: MIN_BOTTOM_THICKNESS_MM },
  ));

  const tipOk = computed.height_to_base_ratio <= MAX_HEIGHT_TO_BASE_RATIO + 1e-9;
  checks.push(check(
    "tip-stability-height",
    tipOk,
    tipOk
      ? `高径比 ${computed.height_to_base_ratio}，未超过 ${MAX_HEIGHT_TO_BASE_RATIO}`
      : `高径比 ${computed.height_to_base_ratio} 超过 ${MAX_HEIGHT_TO_BASE_RATIO}，存在倾倒风险`,
    {
      height_mm: spec.height_mm,
      bottom_diameter_mm: spec.bottom_diameter_mm,
      height_to_base_ratio: computed.height_to_base_ratio,
      max_ratio: MAX_HEIGHT_TO_BASE_RATIO,
    },
  ));

  const baseOk = computed.base_to_top_ratio + 1e-9 >= MIN_BASE_TO_TOP_RATIO;
  checks.push(check(
    "tip-stability-base",
    baseOk,
    baseOk
      ? `底径/口径比 ${computed.base_to_top_ratio}，达到 ${MIN_BASE_TO_TOP_RATIO}`
      : `底径/口径比 ${computed.base_to_top_ratio} 低于 ${MIN_BASE_TO_TOP_RATIO}，底座过窄`,
    {
      bottom_diameter_mm: spec.bottom_diameter_mm,
      top_diameter_mm: spec.top_diameter_mm,
      base_to_top_ratio: computed.base_to_top_ratio,
      min_ratio: MIN_BASE_TO_TOP_RATIO,
    },
  ));

  if (spec.handle) {
    const handleHeightOk = spec.handle.clearance_height_mm + 1e-9 >= MIN_HANDLE_CLEARANCE_HEIGHT_MM;
    checks.push(check(
      "handle-clearance-height",
      handleHeightOk,
      handleHeightOk
        ? `把手净空高 ${formatMm(spec.handle.clearance_height_mm)} mm，手指可握入`
        : `把手净空高 ${formatMm(spec.handle.clearance_height_mm)} mm 低于 ${MIN_HANDLE_CLEARANCE_HEIGHT_MM} mm，握不进`,
      { clearance_height_mm: spec.handle.clearance_height_mm, min_mm: MIN_HANDLE_CLEARANCE_HEIGHT_MM },
    ));
    const handleWidthOk = spec.handle.clearance_width_mm + 1e-9 >= MIN_HANDLE_CLEARANCE_WIDTH_MM;
    checks.push(check(
      "handle-clearance-width",
      handleWidthOk,
      handleWidthOk
        ? `把手净空宽 ${formatMm(spec.handle.clearance_width_mm)} mm，手指可握入`
        : `把手净空宽 ${formatMm(spec.handle.clearance_width_mm)} mm 低于 ${MIN_HANDLE_CLEARANCE_WIDTH_MM} mm，握不进`,
      { clearance_width_mm: spec.handle.clearance_width_mm, min_mm: MIN_HANDLE_CLEARANCE_WIDTH_MM },
    ));
    const handleThickOk = spec.handle.thickness_mm + 1e-9 >= MIN_HANDLE_THICKNESS_MM;
    checks.push(check(
      "handle-thickness",
      handleThickOk,
      handleThickOk
        ? `把手截面厚度 ${formatMm(spec.handle.thickness_mm)} mm`
        : `把手截面厚度 ${formatMm(spec.handle.thickness_mm)} mm 低于 ${MIN_HANDLE_THICKNESS_MM} mm`,
      { thickness_mm: spec.handle.thickness_mm, min_mm: MIN_HANDLE_THICKNESS_MM },
    ));
  }

  if (spec.lid) {
    const fit = spec.lid.fit_clearance_mm;
    const fitOk = fit + 1e-9 >= MIN_LID_FIT_CLEARANCE_MM && fit <= MAX_LID_FIT_CLEARANCE_MM + 1e-9;
    let message: string;
    if (fit < 0) message = `杯盖配合间隙 ${formatMm(fit)} mm 为负，存在穿模干涉`;
    else if (fit < MIN_LID_FIT_CLEARANCE_MM) message = `杯盖配合间隙 ${formatMm(fit)} mm 过小，接近零间隙`;
    else if (fit > MAX_LID_FIT_CLEARANCE_MM) message = `杯盖配合间隙 ${formatMm(fit)} mm 过大，容易松脱`;
    else message = `杯盖配合间隙 ${formatMm(fit)} mm，处于可装配范围`;
    checks.push(check(
      "lid-fit-clearance",
      fitOk,
      message,
      {
        fit_clearance_mm: fit,
        min_mm: MIN_LID_FIT_CLEARANCE_MM,
        max_mm: MAX_LID_FIT_CLEARANCE_MM,
      },
    ));
  }

  const geometric: GeometricAnnotations = {
    kind: "geometric-computed",
    computed_volume_ml: computed.computed_volume_ml,
    target_volume_ml: spec.target_volume_ml,
    volume_delta_ml: volumeDelta,
    volume_delta_ratio: Math.round(volumeRatio * 1000) / 1000,
    height_mm: spec.height_mm,
    top_diameter_mm: spec.top_diameter_mm,
    bottom_diameter_mm: spec.bottom_diameter_mm,
    wall_thickness_mm: spec.wall_thickness_mm,
    bottom_thickness_mm: spec.bottom_thickness_mm,
    inner_top_diameter_mm: roundMm(computed.inner_top_radius_mm * 2),
    inner_bottom_diameter_mm: roundMm(computed.inner_bottom_radius_mm * 2),
    inner_cavity_height_mm: computed.inner_cavity_height_mm,
    fill_height_mm: computed.fill_height_mm,
    fill_headspace_mm: FILL_HEADSPACE_MM,
    height_to_base_ratio: computed.height_to_base_ratio,
    base_to_top_ratio: computed.base_to_top_ratio,
    handle: spec.handle ? { ...spec.handle } : undefined,
    lid: spec.lid ? { ...spec.lid } : undefined,
  };

  return {
    passed: checks.every(item => item.passed),
    computed,
    checks,
    annotations: {
      source: "product-spec@1",
      geometric,
      render_preview: {
        kind: "render-preview-note",
        note: "三维预览与工程蓝图为渲染示意，图纸、规格卡与字幕中的尺寸和容积以几何实算值为准。",
      },
    },
  };
}

export function assertVerified(verification: VerifyResult): void {
  if (!verification.passed) {
    const failed = verification.checks.filter(item => !item.passed).map(item => item.message).join("；");
    throw new Error("产品规格未通过物理校验：" + failed);
  }
}
