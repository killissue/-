export {
  CUP_MATERIALS,
  PRODUCT_SPEC_SCHEMA,
  cupAppearanceColorsSchema,
  cupAppearanceSchema,
  cupHandleSchema,
  cupLidSchema,
  cupMaterialSchema,
  cupProductSpecSchema,
  parseProductSpec,
  productSpecSchema,
} from "./contract.ts";
export type {
  BomItem,
  CupAppearance,
  CupHandle,
  CupLid,
  CupMaterial,
  CupMaterialSpec,
  CupProductSpec,
  ProductSpec,
} from "./contract.ts";
export {
  FILL_HEADSPACE_MM,
  MAX_HEIGHT_TO_BASE_RATIO,
  MAX_LID_FIT_CLEARANCE_MM,
  MIN_BASE_TO_TOP_RATIO,
  MIN_BOTTOM_THICKNESS_MM,
  MIN_HANDLE_CLEARANCE_HEIGHT_MM,
  MIN_HANDLE_CLEARANCE_WIDTH_MM,
  MIN_HANDLE_THICKNESS_MM,
  MIN_LID_FIT_CLEARANCE_MM,
  MIN_WALL_THICKNESS_MM,
  VOLUME_TOLERANCE_RATIO,
  computeCupMetrics,
  formatMl,
  formatMm,
  verifyProductSpec,
} from "./verify.ts";
export type {
  ComputedCupMetrics,
  GeometricAnnotations,
  VerifyCheck,
  VerifyResult,
  HomologousAnnotations,
} from "./verify.ts";
export { generateCupForma, sanitizeFormaComment } from "./cup-forma.ts";
export { renderSpecSheetSvg } from "./spec-sheet.ts";
export {
  CSS_SAFE_HEX,
  cssSafeHexSchema,
  isCssSafeHex,
  normalizeCssSafeHex,
  parseCssSafeHex,
  resolveProductColors,
} from "./color.ts";
export type { CupAppearanceColors, ResolvedProductColors } from "./color.ts";
export {
  blueprintMappedBoxes,
  measureBlueprintFrame,
  padBox,
  renderBlueprintSvg,
  unionBoxes,
} from "./blueprint.ts";
export type { BlueprintViewKind, Box } from "./blueprint.ts";
export { PRODUCT_VIDEO_PLAN_SCHEMA, buildVideoPlan, parseProductVideoPlan } from "./video-plan.ts";
export type { ProductVideoPlan, VideoPlanOptions, VideoShotPlan } from "./video-plan.ts";

import { parseProductSpec, type ProductSpec } from "./contract.ts";
import { generateCupForma } from "./cup-forma.ts";
import { renderSpecSheetSvg } from "./spec-sheet.ts";
import { renderBlueprintSvg } from "./blueprint.ts";
import { verifyProductSpec, type VerifyResult } from "./verify.ts";
import { buildVideoPlan, type ProductVideoPlan } from "./video-plan.ts";

export type ProductArtifacts = {
  spec: ProductSpec;
  verification: VerifyResult;
  forma: string;
  specSheetSvg: string;
  blueprintSvg: string;
  videoPlan: ProductVideoPlan;
};

export function evaluateProductSpec(input: unknown): { spec: ProductSpec; verification: VerifyResult } {
  const spec = parseProductSpec(input);
  return { spec, verification: verifyProductSpec(spec) };
}

export function buildProductArtifacts(input: unknown): ProductArtifacts {
  const { spec, verification } = evaluateProductSpec(input);
  return {
    spec,
    verification,
    forma: generateCupForma(spec, verification),
    specSheetSvg: renderSpecSheetSvg(spec, verification),
    blueprintSvg: renderBlueprintSvg(spec, verification),
    videoPlan: buildVideoPlan(spec, verification),
  };
}
