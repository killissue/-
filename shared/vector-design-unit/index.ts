import {
  DESIGN_UNIT_SCHEMA,
  createDesignUnitInputSchema,
  type CreateDesignUnitInput,
  type DesignTokens,
  type DesignUnit,
  type Diagnostic,
  type TokenPresetId,
} from "./contract.ts";
import { layoutNewsBriefing } from "./news-briefing.ts";
import { renderDesignUnitSvg as renderSvg } from "./render.ts";
import { inspectSvg, sanitizeSvg as sanitize } from "./sanitize.ts";
import { resolveTokens, validateContrast, validateTypography } from "./tokens.ts";

export {
  ASPECT_IDS,
  CANVAS_PRESETS,
  COLOR_ROLES,
  DESIGN_UNIT_SCHEMA,
  HARD_TEXT_FLOOR_PX,
  LAYOUT_ROLES,
  NEWS_MOTIFS,
  SECONDARY_TEXT_FLOOR_PX,
  TOKEN_PRESET_IDS,
  canvasScale,
  readabilityFloors,
  safeBox,
} from "./contract.ts";
export type {
  AspectId,
  CanvasPreset,
  ColorRole,
  CreateDesignUnitInput,
  DesignTokens,
  DesignUnit,
  Diagnostic,
  LayoutRole,
  LayoutSlot,
  NewsBriefingContent,
  OverflowWarning,
  TokenPresetId,
} from "./contract.ts";
export { SAMPLE_NEWS_BRIEFING } from "./news-briefing.ts";
export { inspectSvg, SVG_LIMITS } from "./sanitize.ts";
export { TOKEN_PRESETS, contrastRatio, resolveTokens, validateContrast } from "./tokens.ts";
export { escapeXml, wrapText } from "./text.ts";
export {
  COMPOSITION_LIMITS,
  assignTextSlots,
  createCompositionRng,
  gradationSeries,
  gridStagger,
  mirrorSymmetry,
  modularGridSubdivide,
  mondrianSplit,
  pickContrastingInk,
  polarArray,
  renderCompositionSvg,
  truchetTile,
} from "./composition.ts";
export type {
  AssignTextSlotsOptions,
  AssignTextSlotsResult,
  AssignedTextSlot,
  CompositionCell,
  CompositionCellRole,
  CompositionRect,
  CompositionSvgInput,
  ContrastingInk,
  GradationSeriesOptions,
  GradationStep,
  MirrorAxis,
  MirrorCopy,
  MirrorItem,
  MirrorSymmetryOptions,
  ModularGridResult,
  ModularGridSubdivideOptions,
  MondrianSplitOptions,
  MondrianSplitResult,
  PolarArrayItem,
  PolarArrayOptions,
  SharedAxis,
  SharedAxisKind,
  TextSlotRole,
  TextSlotSpec,
  TruchetArc,
  TruchetTile,
  TruchetTileOptions,
  TruchetTileResult,
} from "./composition.ts";

export function createDesignUnit(input: CreateDesignUnitInput): DesignUnit {
  const parsed = createDesignUnitInputSchema.parse(input);
  const canvasTokens = resolveTokens(parsed.tokens);
  const laidPreview = layoutNewsBriefing(parsed.aspect, parsed.content, canvasTokens);
  const tokens = resolveTokens(parsed.tokens, laidPreview.canvas);
  const laid = layoutNewsBriefing(parsed.aspect, parsed.content, tokens);
  return {
    schema: DESIGN_UNIT_SCHEMA,
    kind: "news-briefing",
    aspect: parsed.aspect,
    canvas: laid.canvas,
    tokens,
    slots: laid.slots,
    primitives: { slot: "visual-slot", items: laid.primitives },
    overflowWarnings: laid.overflowWarnings,
    content: parsed.content,
  };
}

export function swapDesignTokens(unit: DesignUnit, tokens: TokenPresetId | DesignTokens): DesignUnit {
  return createDesignUnit({
    kind: unit.kind,
    aspect: unit.aspect,
    tokens,
    content: unit.content,
  });
}

export function renderDesignUnitSvg(unit: DesignUnit): string {
  return sanitize(renderSvg(unit));
}

export type ValidationResult = {
  ok: boolean;
  diagnostics: Diagnostic[];
  overflowWarnings: DesignUnit["overflowWarnings"];
  svg?: string;
};

export function validateDesignUnit(input: DesignUnit | CreateDesignUnitInput | string): ValidationResult {
  if (typeof input === "string") {
    const inspected = inspectSvg(input);
    return {
      ok: inspected.ok,
      diagnostics: inspected.diagnostics,
      overflowWarnings: [],
      svg: inspected.ok ? inspected.svg : undefined,
    };
  }
  const unit = "schema" in input && input.schema === DESIGN_UNIT_SCHEMA
    ? input as DesignUnit
    : createDesignUnit(input as CreateDesignUnitInput);
  const diagnostics: Diagnostic[] = [
    ...validateContrast(unit.tokens),
    ...validateTypography(unit.tokens, unit.canvas),
  ];
  for (const warning of unit.overflowWarnings) {
    diagnostics.push({
      code: warning.code,
      severity: "error",
      message: warning.message,
      slot: warning.slot,
      evidence: { used: warning.used, budget: warning.budget },
    });
  }
  let svg: string | undefined;
  try {
    svg = renderDesignUnitSvg(unit);
    diagnostics.push(...inspectSvg(svg).diagnostics.filter(item => item.severity === "error"));
  } catch (error) {
    diagnostics.push({
      code: "svg-render",
      severity: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
  return {
    ok: diagnostics.every(item => item.severity !== "error"),
    diagnostics,
    overflowWarnings: unit.overflowWarnings,
    svg,
  };
}

export function sanitizeSvg(svg: string): string {
  return sanitize(svg);
}
