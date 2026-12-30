import { z } from "zod";
import { COLOR_ROLES, TOKEN_PRESET_IDS } from "../vector-design-unit/index.ts";
import { cssSafeHexSchema } from "./color.ts";

/** Product engineering single source of truth. Distinct from workbench actions. */
export const PRODUCT_SPEC_SCHEMA = "product-spec@1" as const;

export const CUP_MATERIALS = ["ceramic", "porcelain", "glass", "stainless-steel"] as const;
export type CupMaterial = (typeof CUP_MATERIALS)[number];

const CONTROL_OR_LINEBREAK = /[\u0000-\u001f\u007f]/;
const boundedText = (max: number) => z.string().trim().min(1).max(max)
  .refine(value => !CONTROL_OR_LINEBREAK.test(value), "禁止控制字符与换行");
const mm = z.number().finite().positive().max(400);
const ml = z.number().finite().positive().max(2000);

export const cupHandleSchema = z.strictObject({
  clearance_height_mm: mm,
  clearance_width_mm: mm,
  thickness_mm: mm,
});

export const cupLidSchema = z.strictObject({
  height_mm: mm,
  /** Radial fit gap. Negative values are parseable so verify can reject interference. */
  fit_clearance_mm: z.number().finite().min(-5).max(8),
});

export const cupAppearanceColorsSchema = z.strictObject({
  body: cssSafeHexSchema.optional(),
  handle: cssSafeHexSchema.optional(),
  lid: cssSafeHexSchema.optional(),
  accent: cssSafeHexSchema.optional(),
});

export const cupAppearanceSchema = z.strictObject({
  token_preset: z.enum(TOKEN_PRESET_IDS),
  body_role: z.enum(COLOR_ROLES),
  handle_role: z.enum(COLOR_ROLES),
  lid_role: z.enum(COLOR_ROLES),
  accent_role: z.enum(COLOR_ROLES),
  colors: cupAppearanceColorsSchema.optional(),
});

export const cupMaterialSchema = z.strictObject({
  body: z.enum(CUP_MATERIALS),
  handle: z.enum(CUP_MATERIALS).optional(),
  lid: z.enum(CUP_MATERIALS).optional(),
  heat_resistant: z.boolean(),
});

export const bomItemSchema = z.strictObject({
  item: boundedText(40),
  material: boundedText(40),
  qty: z.number().int().min(1).max(20),
  note: boundedText(80).optional(),
});

export const cupProductSpecSchema = z.strictObject({
  schema: z.literal(PRODUCT_SPEC_SCHEMA),
  kind: z.literal("cup"),
  name: boundedText(60),
  positioning: boundedText(80),
  use_scene: boundedText(80),
  target_volume_ml: ml,
  top_diameter_mm: mm,
  bottom_diameter_mm: mm,
  height_mm: mm,
  wall_thickness_mm: z.number().finite().positive().max(20),
  bottom_thickness_mm: z.number().finite().positive().max(30),
  handle: cupHandleSchema.optional(),
  lid: cupLidSchema.optional(),
  material: cupMaterialSchema,
  appearance: cupAppearanceSchema,
  selling_points: z.array(boundedText(80)).min(1).max(6),
  bom: z.array(bomItemSchema).min(1).max(12),
});

export const productSpecSchema = cupProductSpecSchema;

export type CupHandle = z.infer<typeof cupHandleSchema>;
export type CupLid = z.infer<typeof cupLidSchema>;
export type CupAppearance = z.infer<typeof cupAppearanceSchema>;
export type CupMaterialSpec = z.infer<typeof cupMaterialSchema>;
export type BomItem = z.infer<typeof bomItemSchema>;
export type CupProductSpec = z.infer<typeof cupProductSpecSchema>;
export type ProductSpec = CupProductSpec;

export function parseProductSpec(input: unknown): ProductSpec {
  const result = productSpecSchema.safeParse(input);
  if (!result.success) {
    throw new Error("product-spec@1 格式不正确：" + result.error.issues.map(issue =>
      (issue.path.join(".") || "spec") + "：" + issue.message,
    ).join("；"));
  }
  return result.data;
}
