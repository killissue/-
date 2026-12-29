import {storyEventTrackInputSchema,storyEventTrackRecordSchema} from "./story-event-track";
import {performancePlanInput,performancePlanSchema} from "./performance-assets";
import {scriptRelationGraphInput, scriptRelationGraphSchema} from "./script-relation-graph";
import { z } from "zod";
import {sketchDrawingOperation} from "./draw-sketch";
import {sketchWriteDocumentSchema} from "./sketch-write-validation";
import { sketchDraftSchema } from "./design-sketch";
import { motionReferenceSchema, targetStartFrame } from "./motion-reference";
import { musicReferenceSchema, musicReferenceInput } from "./music-timing";
import { effectTuningSchema } from "./effect-tuning";
import { referenceMeasurementSchema } from "./reference-measurement";

export const propertyLabels = { tone: "视觉基调", environment: "环境", light: "光源", material: "材质", motion: "运动语言", duration: "时长（秒）" };
export const propertyKey = z.enum(["tone", "environment", "light", "material", "motion", "duration"]);
export const designId = z.string().regex(/^[a-z0-9_-]{1,80}$/i);
const title = z.string().trim().min(1).max(120);
const text = z.string().trim().min(1).max(15000);
const value = z.string().trim().min(1).max(160);
const actor = z.enum(["user", "ai"]);
const time = z.iso.datetime();
export const featureMap = z.partialRecord(propertyKey, value);
export const mediaRef = z.object({ run_id: z.number().int().positive(), batch_id: z.string().min(1).max(160), ref: z.string().min(1).max(500),
  range: z.tuple([z.number().nonnegative(), z.number().positive()]).refine(([start,end]) => start < end, "预览区间无效").optional() });
const noteRef = z.object({ run_id: z.number().int().positive(), annotation_id: z.number().int().positive(), req_version: z.number().int().positive() });
export const candidateRef = z.object({ id: designId, revision: z.number().int().positive() });
const percent = z.number().min(0).max(100);
export const visualPlanSchema = z.object({
  framing: z.string().trim().min(1).max(300),
  fps: z.number().int().min(1).max(120),
  frames: z.number().int().min(1).max(36000),
  focus: designId,
  palette: z.array(z.object({ id: designId, label: title, hex: z.string().regex(/^#[0-9a-f]{6}$/i) })).min(1).max(12),
  layers: z.array(z.object({ id: designId, label: title, color: designId,
    role: z.enum(["subject", "support", "background"]),
    rect: z.tuple([percent, percent, percent.positive(), percent.positive()]),
  })).min(1).max(20),
  beats: z.array(z.object({ frame: z.number().int().nonnegative(), label: title,
    detail: z.string().trim().min(1).max(300), layer: designId,
  })).max(24),
  stills: z.array(z.object({ frame: z.number().int().nonnegative(), ref: mediaRef.shape.ref })).max(8).default([]),
  background: z.array(z.object({ frame: z.number().int().nonnegative(), label: title, color: designId })).max(16).default([]),
}).refine(plan => {
  const layerIds = new Set(plan.layers.map(item => item.id));
  const colorIds = new Set(plan.palette.map(item => item.id));
  return layerIds.size === plan.layers.length && colorIds.size === plan.palette.length &&
    layerIds.has(plan.focus) && plan.layers.every(({color,rect:[x,y,w,h]}) => colorIds.has(color) && x+w<=100.00001 && y+h<=100.00001) &&
    plan.beats.every((item,i) => item.frame < plan.frames && layerIds.has(item.layer) && (i===0 || item.frame>plan.beats[i-1]!.frame)) &&
    plan.stills.every((item,i) => item.frame < plan.frames && (i===0 || item.frame>plan.stills[i-1]!.frame)) &&
    plan.background.every((item,i) => item.frame < plan.frames && colorIds.has(item.color) && (i===0 || item.frame>plan.background[i-1]!.frame));
}, "视觉方案的元素、色彩引用或帧范围无效");
export type VisualPlan = z.infer<typeof visualPlanSchema>;
const candidateInput = z.object({ title, description: text, features: featureMap.default({}), keys: z.array(propertyKey).max(6).default([]),
  neighbors: z.boolean().default(false), preview: mediaRef.nullable().default(null), annotation: noteRef.nullable().default(null), visual: visualPlanSchema.optional(), reference_measurement: referenceMeasurementSchema.optional() });
const candidate = candidateInput.extend({ id: designId, revision: z.number().int().positive(), author: actor, source_fingerprint: z.string(), at: time });
const contract = z.object({ id: designId, basis: z.string(), dependencies: z.array(z.tuple([z.string(), z.string()])),
  option: candidateRef, segment_id: designId, scope: z.string(), approved_at: time, approver: z.literal("user"),
  invariants: z.array(z.string()), allowed_variations: z.array(z.string()), acceptance: z.array(z.string()), sources: z.array(mediaRef), annotations: z.array(noteRef),
  reference_measurement: referenceMeasurementSchema.optional() });
const override = z.object({ key: propertyKey, value, reason: z.string().trim().min(1).max(800) });
const source = z.object({ kind: z.enum(["scene", "script", "manual"]), ref: z.string(), revision: z.string(), start: z.number().int().nonnegative(), end: z.number().int().nonnegative() });
const segment = z.object({ id: designId, title, text, scene_id: z.number().int().positive().nullable(), source,
  motion_reference: motionReferenceSchema.optional(),
  music_reference: musicReferenceSchema.optional(),
  effect_tuning: effectTuningSchema.optional(),
  candidates: z.array(candidate).max(40), selected: candidateRef.nullable(), confirmation: contract.nullable(), overrides: z.array(override).max(6) });
const rule = z.object({ scene_id: z.number().int().positive().nullable(), key: propertyKey, value,
  kind: z.enum(["hard", "soft", "free"]), source: actor });
const relation = z.object({ from: designId, to: designId, kind: z.enum(["scene", "object", "transition"]), source: z.enum(["user", "rule", "ai"]), confidence: z.number().min(0).max(1), at: time });
export const designStateSchema = z.object({ schema_version: z.literal(1), segments: z.array(segment).max(500), archived: z.array(segment),
  aliases: z.record(designId, designId), rules: z.array(rule).max(600), relations: z.array(relation).max(1500),
  sketches: z.array(sketchDraftSchema).max(80).optional(),
  script_relation_graph:scriptRelationGraphSchema.optional(), performance_plan:performancePlanSchema.optional(), story_event_track:storyEventTrackRecordSchema.optional() });
export type DesignState = z.infer<typeof designStateSchema>;
export type Segment = z.infer<typeof segment>;
export type Candidate = z.infer<typeof candidate>;
export type CandidateRef = z.infer<typeof candidateRef>;
export type DesignContract = z.infer<typeof contract>;
export type PropertyKey = z.infer<typeof propertyKey>;
export type DesignRule = z.infer<typeof rule>;

const id = { segment_id: designId };
export const paperBranchSchema=z.strictObject({
  parent:z.number().int().positive().nullable(),name:z.string().trim().min(1).max(80),
  brief:z.string().max(500),idea:z.string().max(500),feedback:z.string().max(500),
  at:z.number().int().nonnegative()
});
export type PaperBranch=z.infer<typeof paperBranchSchema>;
export const designOperationSchema = z.discriminatedUnion("kind", [
  sketchDrawingOperation,
  z.object({kind:z.literal("performance_plan"),plan:performancePlanInput.nullable()}),
  z.strictObject({kind:z.literal("story_event_track"),track:storyEventTrackInputSchema.nullable()}),
  z.object({kind:z.literal("script_relation_graph"),graph:scriptRelationGraphInput}),
  z.strictObject({ kind: z.literal("sketch"), sketch_id: designId, sketch: sketchWriteDocumentSchema, branch:paperBranchSchema.optional() }),
  z.object({ kind: z.literal("music_reference"), ...id, reference:musicReferenceInput.nullable() }),
  z.object({ kind: z.literal("effect_tuning"), ...id, tuning:effectTuningSchema }),
  z.object({ kind: z.literal("motion_reference"), ...id, reference: z.object({
    collection_id: z.uuid(), analysis_id: z.uuid(), target_start_frame: targetStartFrame,
  }).nullable() }),
  z.object({ kind: z.literal("initialize"), from: z.enum(["scenes", "script"]) }),
  z.object({ kind: z.literal("append"), title, text, scene_id: z.number().int().positive().nullable().default(null) }),
  z.object({ kind: z.literal("edit"), ...id, title, text, scene_id: z.number().int().positive().nullable().optional() }),
  z.object({ kind: z.literal("adopt_script_paragraph"), segment_id: designId.optional(), version: z.number().int().positive(), start: z.number().int().nonnegative() }),
  z.object({ kind: z.literal("split"), ...id, first: text, second: text }),
  z.object({ kind: z.literal("merge"), ...id }),
  z.object({ kind: z.literal("move"), ...id, offset: z.union([z.literal(-1), z.literal(1)]) }),
  z.object({ kind: z.literal("archive"), ...id }),
  z.object({ kind: z.literal("restore"), revision: z.number().int().positive() }),
  z.object({ kind: z.literal("rule"), rule: rule.omit({ source: true }) }),
  z.object({ kind: z.literal("remove_rule"), scene_id: rule.shape.scene_id, key: propertyKey }),
  z.object({ kind: z.literal("override"), ...id, override }),
  z.object({ kind: z.literal("remove_override"), ...id, key: propertyKey }),
  z.object({ kind: z.literal("candidate"), ...id, previous_id: designId.optional(), candidate: candidateInput }),
  z.object({ kind: z.literal("select"), ...id, option: candidateRef }),
  z.object({ kind: z.literal("confirm"), ...id }),
  z.object({ kind: z.literal("review_many"), segment_ids: z.array(designId).min(1).max(500) }),
  z.object({ kind: z.literal("relation"), relation: relation.omit({ at: true }).extend({ source: z.enum(["user", "ai"]) }) }),
  z.object({ kind: z.literal("remove_relation"), from: designId, to: designId, relation_kind: relation.shape.kind }),
]);
export type DesignOperation = z.infer<typeof designOperationSchema>;
export const designStatus = z.enum(["green", "gray", "yellow", "red"]);
export type DesignStatus = z.infer<typeof designStatus>;
export const designViewSchema = z.object({ project_id: z.number(), revision: z.number(), fps:z.number(), script_version:z.number().int().positive().optional(), state: designStateSchema, story_event_status:z.object({state:z.enum(["current","stale"]),reason:z.string().optional()}).optional(),
  statuses: z.array(z.object({ id: designId, status: designStatus, reasons: z.array(z.string()), fingerprint: z.string(), contract_active: z.boolean() })),
  scenes: z.array(z.object({ id: z.number(), title: z.string() })),
});
export type DesignView = z.infer<typeof designViewSchema>;

export const blankDesign = (): DesignState => ({ schema_version: 1, segments: [], archived: [], aliases: {}, rules: [], relations: [] });
