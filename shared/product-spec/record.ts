import { z } from "zod";
import { productSpecSchema } from "./contract.ts";

export const productSpecArtifactsSchema = z.strictObject({
  spec_sheet_svg: z.string().min(1).max(256_000),
  blueprint_svg: z.string().min(1).max(256_000),
  forma: z.string().min(1).max(64_000),
  files: z.strictObject({
    spec_sheet: z.literal("spec-sheet.svg"),
    blueprint: z.literal("blueprint.svg"),
    forma: z.literal("product.forma"),
  }),
  forma_3d: z.strictObject({
    invoked: z.boolean(),
    status: z.string(),
    blueprint_3d_svg: z.string().max(512_000).optional(),
  }).optional(),
});

export const productSpecRecordSchema = z.strictObject({
  project_id: z.number().int().positive(),
  revision: z.number().int().positive(),
  spec: productSpecSchema,
  artifacts: productSpecArtifactsSchema.nullable(),
});

export type ProductSpecArtifacts = z.infer<typeof productSpecArtifactsSchema>;
export type ProductSpecRecord = z.infer<typeof productSpecRecordSchema>;
