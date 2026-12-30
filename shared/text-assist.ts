import { imaginationInput, intentText } from "./project-imagination";
import { z } from "zod";
import { scriptStyleSchema } from "./script-styles";
import { compareProcessingPriority, type ProcessingStage } from "./processing-priority";
import { scriptParagraphs, type ScriptSpan } from "./script-paragraphs";
import { locateTextAnchor, type TextNote } from "./text-review";

export const textAssistLimits = { selection: 2400, context: 600, skills: 5 } as const;
export const textAssistSkillSlugsSchema = z.array(z.string().min(1).max(256)).max(textAssistLimits.skills)
  .refine(items => new Set(items).size === items.length);

export const textAssistRequestSchema = z.object({
  mode: z.enum(["diagnose", "rewrite"]),
  project_id:z.number().int().positive().optional(),
  selected: z.string().max(textAssistLimits.selection).refine(value => !!value.trim()),
  before: z.string().max(textAssistLimits.context),
  after: z.string().max(textAssistLimits.context),
  style: scriptStyleSchema,
  skill_slugs: textAssistSkillSlugsSchema.optional(),
  selection_skill_slugs: textAssistSkillSlugsSchema.optional(),
  manuscript: z.string().optional(),
  direction: z.object({
    instruction: z.string().trim().min(1).max(1000),
    materials: z.array(z.string().max(1000)).max(8),
  }).optional(),
});

export function textAssistSkillOrder(script: string, version: number | null, range: ScriptSpan,
  defaults: readonly string[], notes: readonly TextNote[]) {
  const manuscript = new Set(defaults);
  const excerpt = new Set<string>();
  const first = script.length - script.trimStart().length;
  const last = script.trimEnd().length;
  const paragraph = scriptParagraphs(script).find(part => part.start <= range.start && part.end >= range.end);
  const scopes: { stage: ProcessingStage; width: number; slugs: string[] }[] = [];
  for (const note of notes) {
    if (!note.references?.skills.length) continue;
    const { start, end } = locateTextAnchor(note.anchor, script, version ?? 0);
    if (start === null || end === null || start > range.start || end < range.end) continue;
    const stage = start <= first && end >= last ? "manuscript" :
      paragraph && start <= paragraph.end - paragraph.text.trimStart().length
        && end >= paragraph.start + paragraph.text.trimEnd().length ? "paragraph" : "selection";
    scopes.push({ stage, width: end - start, slugs: note.references.skills.map(skill => skill.slug) });
  }
  scopes.sort((left, right) => compareProcessingPriority(left, right) || right.width - left.width);
  for (const scope of scopes) for (const slug of scope.slugs) {
    if (scope.stage === "manuscript") manuscript.add(slug);
    else if (!manuscript.has(slug)) excerpt.add(slug);
  }
  return { manuscript: [...manuscript], excerpt: [...excerpt] };
}

export function withRewriteSkill(skills: ReturnType<typeof textAssistSkillOrder>, slug?: string) {
  // This default is a selection-level reference; choosing it alone doesn't send the full manuscript.
  if (!slug || skills.manuscript.includes(slug) || skills.excerpt.includes(slug)) return skills;
  return { ...skills, excerpt: [slug, ...skills.excerpt] };
}

export const textAssistContentSchema = z.strictObject({
  findings: z.array(z.strictObject({ dimension: z.string(), quote: z.string(), suggestion: z.string() })),
  rewrite: z.string().nullable(),
  changes: z.array(z.string()),
});

export type TextAssistRequest = z.infer<typeof textAssistRequestSchema>;
export type TextAssistSkillReference = { slug: string; name: string; source: "installed" | "registry" | "builtin" };
export type TextAssistResult = z.infer<typeof textAssistContentSchema> & {
  source: "model" | "local";
  notice?: string;
  skill_references?: TextAssistSkillReference[];
};

import {semanticCategoryId} from "./semantic-categories";

export const firstDraftBriefSchema = z.object({
  creative_intent:intentText.optional(),
  semantic_category_id:semanticCategoryId.optional(),
  title: z.string().trim().min(1).max(160),
  goal: z.string().trim().min(1).max(2000),
  style: scriptStyleSchema,
});

export const firstDraftRequestSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("context"),project_id:z.number().int().positive().optional() }),
  imaginationInput.extend({operation:z.literal("imagine")}),
  firstDraftBriefSchema.extend({ operation: z.literal("generate"), use_default: z.boolean().default(true) }),
]);

export const firstDraftContentSchema = z.strictObject({ script: z.string().trim().min(1).max(24000) });
export type FirstDraftBrief = z.infer<typeof firstDraftBriefSchema>;
export type FirstDraftResult = { script: string | null; notice?: string; skill_reference?: TextAssistSkillReference };
