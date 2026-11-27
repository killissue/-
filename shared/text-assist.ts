import { z } from "zod";
import { scriptStyleSchema } from "./script-styles";

export const textAssistLimits = { selection: 2400, context: 600 } as const;

export const textAssistRequestSchema = z.object({
  mode: z.enum(["diagnose", "rewrite"]),
  selected: z.string().max(textAssistLimits.selection).refine(value => !!value.trim()),
  before: z.string().max(textAssistLimits.context),
  after: z.string().max(textAssistLimits.context),
  style: scriptStyleSchema,
});

export const textAssistContentSchema = z.strictObject({
  findings: z.array(z.strictObject({ dimension: z.string(), quote: z.string(), suggestion: z.string() })),
  rewrite: z.string().nullable(),
  changes: z.array(z.string()),
});

export type TextAssistRequest = z.infer<typeof textAssistRequestSchema>;
export type TextAssistResult = z.infer<typeof textAssistContentSchema> & {
  source: "model" | "local";
  notice?: string;
};
