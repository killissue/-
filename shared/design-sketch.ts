import { sourceSketchRelationSchema } from "./script-relation-graph";
import { z } from "zod";
import { annotationDesignResourcesSchema } from "./annotation-resources";
import { layerPair, retainedLayerRelations } from "./sketch-layer-relations";

import {motionScriptSchema,validBindings} from "./sketch-scripts";

const id = z.string().regex(/^[a-z0-9_-]{1,80}$/i);
const percent = z.number().min(0).max(100);
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
export const sketchKindSchema = z.enum(["rect", "ellipse", "line", "arrow", "text", "figure", "primitive3d"]);
export const sketchAspectSchema = z.enum(["wide", "portrait", "square"]);
export const sketchPoseSchema = z.enum(["front", "standing", "walking"]);
export const sketchPoseFiles = {
  front: "/guides/design-assets/public-sign-figure/front.svg",
  standing: "/guides/design-assets/public-sign-figure/standing.svg",
  walking: "/guides/design-assets/public-sign-figure/walking.svg",
} as const;
const unit=z.number().min(0).max(1);
export const sketchMaterialSchema = z.enum(["flat", "matte", "metal", "gloss"]);
export const sketchTextureSchema = z.enum(["none", "paper", "grain", "brushed", "grid"]);
export const sketchSurfaceSchema = z.strictObject({
  material: sketchMaterialSchema,
  texture: sketchTextureSchema,
  roughness: unit,
  textureStrength: unit,
  textureScale: z.number().min(.5).max(3),
});
export type SketchSurface = z.infer<typeof sketchSurfaceSchema>;
export const defaultSketchSurface: Readonly<SketchSurface> = {
  material: "flat", texture: "none", roughness: .55, textureStrength: .35, textureScale: 1,
};
export const sketchPrimitiveKindSchema = z.enum(["box", "sphere", "cylinder", "cone"]);
const orientation = z.number().min(-180).max(180);
export const sketchPrimitiveSchema = z.strictObject({
  kind: sketchPrimitiveKindSchema,
  rotationX: orientation,
  rotationY: orientation,
  rotationZ: orientation,
});
export type SketchPrimitive = z.infer<typeof sketchPrimitiveSchema>;
export const defaultSketchPrimitive: Readonly<SketchPrimitive> = {
  kind: "box", rotationX: -22, rotationY: 32, rotationZ: 0,
};
export const sketchMotionSchema=z.object({
  kind:z.enum(["tween","fall","arc"]),
  curve:z.tuple([unit,unit,unit,unit]),
  gravity:z.number().min(.1).max(40),
  bounce:z.number().min(0).max(.85),
  // The motion editor keeps a stable arch independently of playback speed.
  path_lift:z.number().min(0).max(60).optional(),
  authored:z.object({start_id:id,section_end:z.number().int().positive().optional()}).optional(),
});
export type SketchMotion=z.infer<typeof sketchMotionSchema>;
export const sketchShapeSchema = z.object({
  id, kind: sketchKindSchema, name: z.string().trim().min(1).max(80),
  x: percent, y: percent, w: percent.min(2), h: percent.min(2),
  rotation: z.number().min(-180).max(180), fill: color, stroke: color,
  border: z.boolean(), shadow: z.boolean(), opacity: percent,
  text: z.string().max(150), note: z.string().max(500),
  inkGroup:id.optional(),
  ink: z.object({paint:color.optional(),width:z.number().min(1).max(32),points:z.array(z.tuple([percent,percent])).min(1).max(2048)}).optional(),
  pose: sketchPoseSchema.optional(),
  // Absence preserves the appearance and serialized data of existing elements.
  surface: sketchSurfaceSchema.optional(),
  primitive: sketchPrimitiveSchema.optional(),
  // Describes the incoming interval for the same element in the same section.
  motion: sketchMotionSchema.optional(),
  references: z.object({
    resources: annotationDesignResourcesSchema.max(8).refine(items => new Set(items.map(item => item.id)).size === items.length),
    skills: z.array(z.string().trim().min(1).max(256)).max(8).refine(items => new Set(items).size === items.length),
  }).optional(),
  locks: z.object({ position: z.boolean(), color: z.boolean(), order: z.boolean() }),
}).refine(shape => (!shape.ink || shape.kind==="line") && shape.x + shape.w <= 100.00001 && shape.y + shape.h <= 100.00001 &&
  (shape.kind !== "figure" || !!shape.pose), "元素位置或人物姿势无效")
  .refine(shape => (shape.kind === "primitive3d") === !!shape.primitive,
    {message:"只有 3D 元素可以包含几何对象，且必须指定形状和旋转", path:["primitive"]});

export const sketchLayerRelationsSchema=z.array(z.strictObject({
  front:id, behind:id, source:sourceSketchRelationSchema.optional(), note:z.string().trim().min(1).max(160).optional(),
})).max(12).refine(items=>new Set(items.map(layerPair)).size===items.length,"不能重复指定同一对图层");
export const sketchKeyframeSchema = z.object({
  id, frame: z.number().int().nonnegative(), section_id: id.optional(), background: color, lockBackground: z.boolean(),
  note: z.string().max(500), shapes: z.array(sketchShapeSchema).max(256),
  layer_relations: sketchLayerRelationsSchema.optional(),
}).refine(frame => new Set(frame.shapes.map(shape => shape.id)).size === frame.shapes.length, "同帧元素标识重复").refine(frame=>!frame.layer_relations ||
  retainedLayerRelations(frame.shapes,frame.layer_relations).length===frame.layer_relations.length, "图层关系与本帧的叠放顺序不一致");
export const sketchAnchorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("segment"), segment_id: id }),
  z.object({ kind: z.literal("frame"), frame: z.number().int().min(0).max(10_000_000) }),
]);
export const sketchDocumentSchema = z.object({
  title: z.string().trim().min(1).max(80),
  anchor: sketchAnchorSchema.nullable(),
  aspect: sketchAspectSchema,
  fps: z.number().int().min(1).max(120),
  frames: z.number().int().min(2).max(14400),
  keyframes: z.array(sketchKeyframeSchema).min(1).max(24),
  motion_scripts: z.array(motionScriptSchema).max(24).optional(),
  // 不存在时沿用旧草图：frames 同时是片段和导出的长度。
  sections: z.array(z.object({ id, start: z.number().int().nonnegative(), end: z.number().int().positive() })).max(24).optional(),
}).refine(validBindings,"动作脚本须绑定起始帧已有元素，同片段内一个元素只能绑定一次")
  .refine(sketch => sketch.keyframes[0]?.frame === 0 &&
  sketch.keyframes.every((frame, i) => frame.frame < sketch.frames && (!i || frame.frame > sketch.keyframes[i-1]!.frame)) &&
  new Set(sketch.keyframes.map(frame => frame.id)).size === sketch.keyframes.length, "关键帧须从第 0 帧开始，时间连续递增且在片段范围内")
  .refine(sketch => {
    if (!sketch.sections) return sketch.keyframes.every(frame => !frame.section_id);
    const sections = new Map(sketch.sections.map(section => [section.id, section]));
    return sections.size === sketch.sections.length && sketch.sections.every((section, i) =>
      section.start < section.end && section.end <= sketch.frames && (!i || section.start >= sketch.sections![i - 1]!.end) &&
      sketch.keyframes.some(frame => frame.frame === section.start && frame.section_id === section.id)) &&
      sketch.keyframes.every(frame => {
        const section = frame.section_id ? sections.get(frame.section_id) : undefined;
        // 端点帧可以放在区间的结束时刻，作为最后一个采样间隔的插值目标。
        return section ? frame.frame >= section.start && frame.frame <= section.end :
          frame.frame === 0 && !frame.section_id && !frame.shapes.length;
      });
  }, "草图片段不能重叠，关键帧须在所属片段内");

export const sketchSubmissionSchema = z.object({
  sketch_id: id,
  title: sketchDocumentSchema.shape.title,
  anchor: sketchDocumentSchema.shape.anchor,
  design_revision: z.number().int().positive(),
  keyframe_count: z.number().int().min(1).max(24),
});
export const motionPointerSchema=z.object({
  sketch_id:id,design_revision:z.number().int().positive(),end_id:id,shape_id:id,
});
export const motionReferenceSchema=motionPointerSchema.extend({
  title:sketchDocumentSchema.shape.title,aspect:sketchAspectSchema,fps:sketchDocumentSchema.shape.fps,
  start:z.number().int().nonnegative(),end:z.number().int().positive(),
  from:sketchShapeSchema,to:sketchShapeSchema,background:color,
}).refine(r=>r.start<r.end && r.end<14400 && r.from.id===r.shape_id && r.to.id===r.shape_id && r.from.kind===r.to.kind);
export type MotionPointer=z.infer<typeof motionPointerSchema>;
export type MotionReference=z.infer<typeof motionReferenceSchema>;
export const sketchLiveSchema=z.object({
  session:id,
  status:z.enum(["drawing","completed","stopped"]),count:z.number().int().min(0).max(48),
  frame:z.number().int().min(0).max(14399),label:z.string().max(80),changed:z.array(id).max(8),
  steps:z.array(z.object({id,label:z.string().max(80),frame:z.number().int().min(0).max(14399)})).max(48),
});
export const sketchDraftSchema = z.object({ id, revision: sketchSubmissionSchema.shape.design_revision, sketch: sketchDocumentSchema,live:sketchLiveSchema.optional() });

export const maxSketchFrames = 14400;
export const sketchExtensionSeconds = 5;
export type SketchTimelineOpen = {
  fps: number;
  through: number;
  sketchId?: string;
  detachedDraftId?: string;
  frozen?: { runId: number; key: string; revision: number };
};

export type SketchLive = z.infer<typeof sketchLiveSchema>;
export type SketchDocument = z.infer<typeof sketchDocumentSchema>;
export type SketchShape = z.infer<typeof sketchShapeSchema>;
export type SketchKeyframe = z.infer<typeof sketchKeyframeSchema>;
export const sketchHeights = { wide: 562.5, portrait: 1777.7778, square: 1000 } as const;
