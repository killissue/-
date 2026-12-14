import { z } from "zod";
import { paragraphBoundary, transitionPickerResourceSchema, transitionResourceSchema } from "./script-transitions";
import { annotationDesignResourceIdsSchema, annotationDesignResourcesSchema } from "./annotation-resources";

const id = z.number().int().positive();
const offsets = { start: z.number().int().nonnegative(), end: z.number().int().positive() };
const validOrder = ({ start, end }: { start: number; end: number }) => end > start;
const textSelectionSchema = z.object(offsets)
  .refine(range => validOrder(range) && range.end - range.start <= 4000, "请选择 1 至 4000 个字符");
export const textRangeSchema = textSelectionSchema.safeExtend({ version_id: id });

const skillSlug = z.string().trim().min(1).max(256);
export const textReferenceInputSchema = z.object({
  guide_ids: z.array(z.string().trim().min(1).max(160)).max(16).optional(),
  skill_slugs: z.array(skillSlug).default([]),
  design_resource_ids: annotationDesignResourceIdsSchema.default([]),
});
export const textSelectionReferencesSchema = textSelectionSchema.safeExtend({ references: textReferenceInputSchema });
const textReferencesSchema = z.object({
  guides: z.array(z.object({ id:z.string(), title:z.string(), path:z.string() })).max(16).optional(),
  skills: z.array(z.object({ slug: skillSlug, name: z.string().trim().min(1) })),
  design_resources: annotationDesignResourcesSchema,
});

export type TextReferences = z.infer<typeof textReferencesSchema>;
export type TextReferenceInput = z.output<typeof textReferenceInputSchema>;

export function hasTextReferences(references?: TextReferences) {
  return Boolean(references?.skills.length || references?.design_resources.length || references?.guides?.length);
}

const anchorSchema = z.object({
  ...offsets,
  version_id: id,
  version_no: id,
  quote: z.string().min(1),
  before: z.string().max(32),
  after: z.string().max(32),
}).refine(validOrder, "锚点结束位置须在开始位置之后");
const body = z.string().trim().min(1).max(4000);
const author = z.string().trim().min(1).max(80).default("用户");
export const textNoteStateSchema = z.object({
  revision: id,
  text: z.string().trim().max(4000),
  author,
  at: z.iso.datetime(),
  original: anchorSchema,
  anchor: anchorSchema,
  resolved: z.boolean(),
  replies: z.array(z.object({ body, author, at: z.iso.datetime() })),
  references: textReferencesSchema.optional(),
  transition: z.object({ resource: transitionResourceSchema, right: anchorSchema }).optional(),
});
export const textNoteBackupSchema = z.object({ id, project_id: id, state: textNoteStateSchema });
export const textNoteSchema = textNoteStateSchema.extend({
  id,
  location: z.object({
    status: z.enum(["anchored","relocated","orphaned"]),
    start: z.number().int().nonnegative().nullable(),
    end: z.number().int().positive().nullable(),
  }),
});
export const textNoteOperationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("reattach"), range: textRangeSchema }),
  z.object({ kind: z.literal("reply"), body, author }),
  z.object({ kind: z.literal("set_resolved"), resolved: z.boolean() }),
  z.object({ kind: z.literal("set_references"), references: textReferenceInputSchema }),
]);
export const paragraphMarkSchema = z.object({
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  mark: z.enum(["+!", "+=", "~!", "~="]),
  source: z.object({ version: id, start: z.number().int().nonnegative(), end: z.number().int().positive() }).nullable(),
});
export const textReviewSchema = z.object({
  version: z.object({ id, number: id }).nullable(),
  notes: z.array(textNoteSchema),
  paragraph_marks: z.array(paragraphMarkSchema),
  transition_resources: z.array(transitionPickerResourceSchema).optional(),
  transitions: z.array(z.object({
    id, revision: id, resource: transitionResourceSchema,
    boundary: z.object({ left_start: z.number().int().nonnegative(), right_start: z.number().int().positive() }).nullable(),
  })).optional(),
});
export type TextAnchor = z.infer<typeof anchorSchema>;
export type TextRange = z.infer<typeof textRangeSchema>;
export type TextNote = z.infer<typeof textNoteSchema>;
export type TextNoteOperation = z.input<typeof textNoteOperationSchema>;
export type ParagraphMark = z.infer<typeof paragraphMarkSchema>;

export const normalizeScript = (text: string) => text.replace(/\r\n?/g, "\n");

export function locateTextAnchor(anchor: TextAnchor, script: string, versionId: number) {
  const at = (status: "anchored" | "relocated", start: number) => ({ status, start, end: start + anchor.quote.length });
  if (versionId === anchor.version_id && script.slice(anchor.start, anchor.end) === anchor.quote) return at("anchored", anchor.start);

  return locateQuote(anchor,script);
}

// Draft annotations have no persisted version id. Reuse the same ambiguity checks.
export function locateQuote(anchor:Pick<TextAnchor,"quote"|"before"|"after">,script:string) {
  if(!anchor.quote)return {status:"orphaned" as const,start:null,end:null};
  let best = -1;
  let score = -1;
  let tied = false;
  let matches = 0;
  for (let start = script.indexOf(anchor.quote); start >= 0; start = script.indexOf(anchor.quote, start + 1)) {
    matches++;
    const end = start + anchor.quote.length;
    let left = 0;
    let right = 0;
    while (left < anchor.before.length && start > left && script[start - left - 1] === anchor.before[anchor.before.length - left - 1]) left++;
    while (right < anchor.after.length && script[end + right] === anchor.after[right]) right++;
    const strength = left + right;
    if (strength > score) { best = start; score = strength; tied = false; }
    else if (strength === score) tied = true;
  }
  if (best >= 0 && (matches === 1 || (!tied && score >= 2))) return { status:"relocated" as const, start:best, end:best+anchor.quote.length };
  return { status: "orphaned" as const, start: null, end: null };
}

export function locateTransition(state: Pick<z.infer<typeof textNoteStateSchema>, "anchor" | "transition">, script: string, versionId: number) {
  if (!state.transition) return null;
  const left = locateTextAnchor(state.anchor, script, versionId);
  const right = locateTextAnchor(state.transition.right, script, versionId);
  if (left.start === null || right.start === null) return null;
  const adjacent = paragraphBoundary(script, left.start, right.start);
  if (!adjacent || left.end !== adjacent.left.end || right.end !== adjacent.right.end) return null;
  return { left_start: left.start, right_start: right.start };
}
