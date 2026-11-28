import { z } from "zod";
import { scriptStyleSchema } from "./script-styles";

export const textAssistLimits = { selection: 2400, context: 600, skills: 5 } as const;
export const textAssistSkillSlugsSchema = z.array(z.string().min(1).max(256)).max(textAssistLimits.skills)
  .refine(items => new Set(items).size === items.length);

export const textAssistRequestSchema = z.object({
  mode: z.enum(["diagnose", "rewrite"]),
  selected: z.string().max(textAssistLimits.selection).refine(value => !!value.trim()),
  before: z.string().max(textAssistLimits.context),
  after: z.string().max(textAssistLimits.context),
  style: scriptStyleSchema,
  skill_slugs: textAssistSkillSlugsSchema.optional(),
});

export const textAssistContentSchema = z.strictObject({
  findings: z.array(z.strictObject({ dimension: z.string(), quote: z.string(), suggestion: z.string() })),
  rewrite: z.string().nullable(),
  changes: z.array(z.string()),
});

export type TextAssistRequest = z.infer<typeof textAssistRequestSchema>;
export type TextAssistSkillReference = { slug: string; name: string; source: "installed" | "registry" };
export type TextAssistResult = z.infer<typeof textAssistContentSchema> & {
  source: "model" | "local";
  notice?: string;
  skill_references?: TextAssistSkillReference[];
};
