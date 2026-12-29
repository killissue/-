import { sourceSketchRelationSchema } from "./script-relation-graph";
import { z } from "zod";
import { annotationDesignResourcesSchema } from "./annotation-resources";
import { layerPair, retainedLayerRelations } from "./sketch-layer-relations";

import {motionScriptSchema,validBindings} from "./sketch-motion-script";

const id = z.string().regex(/^[a-z0-9_-]{1,80}$/i);
const percent = z.number().min(0).max(100);
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
export const sketchImageByteLimit=510000;
export const sketchImageSrcMax=700000;
const sketchImageSrcPattern=/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
function sketchImageDecodedBytes(src:string){
 const payload=src.slice(src.indexOf(",")+1);
 const pad=payload.endsWith("==")?2:payload.endsWith("=")?1:0;
 return Math.floor(payload.length*3/4)-pad;
}
export const sketchImageSrcSchema=z.string().max(sketchImageSrcMax)
 .regex(sketchImageSrcPattern,"图片仅支持 PNG、JPEG 或 WebP 的内嵌 data URL")
 .refine(src=>sketchImageDecodedBytes(src)<=sketchImageByteLimit,"单张图片上限 510000 字节");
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
export const sketchRoughSchema=z.strictObject({
 seed:z.number().int().min(1).max(2147483647),roughness:z.number().min(.1).max(2.5),
 bowing:z.number().min(0).max(2),fillStyle:z.enum(["hachure","solid","cross-hatch","zigzag"]),
});
export type SketchRough=z.infer<typeof sketchRoughSchema>;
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
// Typography is opt-in. Font families are local/system CSS family names only;
// no URLs, CSS declarations or external font fetches are accepted.
export const sketchFontSchema=z.string().trim().min(1).max(120).regex(/^[\p{L}\p{N} _,\-]+$/u,"字体请填写本地字体族，如 Noto Sans CJK SC, sans-serif");
export const sketchTextAlignSchema=z.enum(["left","center","right"]);
export const sketchFontSizeSchema=z.number().min(1).max(1000);
export const sketchFontWeightSchema=z.number().int().min(100).max(900);
export const sketchLetterSpacingSchema=z.number().min(-20).max(100);
export const sketchLightSchema=z.strictObject({
  dx:z.number().min(-200).max(200).describe("投影横向偏移，画布宽1000的 SVG 坐标单位；正值向右"),
  dy:z.number().min(-200).max(200).describe("投影纵向偏移，同 SVG 坐标单位；正值向下"),
  blur:z.number().min(0).max(80).describe("高斯模糊标准差，同 SVG 坐标单位"),
  opacity:unit.describe("投影不透明度，0–1"),
  color:color.describe("投影颜色"),
});
export type SketchLight=z.infer<typeof sketchLightSchema>;
export const defaultSketchLight:Readonly<SketchLight>={dx:4,dy:8,blur:6,opacity:.52,color:"#120f18"};
export const sketchCastSchema=z.strictObject({
  enabled:z.boolean().optional().describe("可覆盖旧 shadow 开关；省略沿用 shadow"),
  strength:z.number().min(0).max(4).optional().describe("不透明度倍率，最终不超过1"),
  distance:z.number().min(0).max(4).optional().describe("全局投影偏移倍率"),
  blur:z.number().min(0).max(4).optional().describe("全局模糊倍率"),
});
export type SketchCast=z.infer<typeof sketchCastSchema>;
export const sketchShapeSchema = z.object({
  id, kind: sketchKindSchema, name: z.string().trim().min(1).max(80),
  x: percent, y: percent, w: percent.min(2), h: percent.min(2),
  rotation: z.number().min(-180).max(180), fill: color, stroke: color,
  border: z.boolean(), shadow: z.boolean(), opacity: percent,
  text: z.string().max(150), note: z.string().max(500),
  font: sketchFontSchema.optional().describe("文字元素的本地字体族；省略沿用原稿字体"),
  fontSize: sketchFontSizeSchema.optional().describe("文字字号，1000宽 SVG 视图单位，不是百分比或成片像素；省略随文字框自动计算"),
  fontWeight: sketchFontWeightSchema.optional().describe("字体粗细100–900，省略650"),
  letterSpacing: sketchLetterSpacingSchema.optional().describe("字距，1000宽 SVG 视图单位；省略保留原间距"),
  textAlign: sketchTextAlignSchema.optional().describe("文字在自身框内左对齐/居中/右对齐"),
  cast: sketchCastSchema.optional().describe("可选的单元素投影覆盖；不写保留旧 shadow 语义"),
  vector:z.strictObject({
    points:z.array(z.tuple([percent,percent])).min(2).max(256),
    closed:z.boolean(), smooth:z.boolean(), width:z.number().min(0).max(50)
  }).optional(),
  image:z.strictObject({
    src:sketchImageSrcSchema,
    ratio:z.number().positive().max(10000), zoom:z.number().min(1).max(8),
    x:percent,y:percent,mask:z.enum(["rect","round","ellipse"])
  }).optional(),
  inkGroup:id.optional(),
  groups:z.array(id).min(1).max(8).optional(),
  instance:z.strictObject({board:id,frame:id,layer:id}).optional(),
  ink: z.object({paint:color.optional(),width:z.number().min(1).max(32),points:z.array(z.tuple([percent,percent])).min(1).max(2048)}).optional(),
  pose: sketchPoseSchema.optional(),
  // Absence preserves the appearance and serialized data of existing elements.
  surface: sketchSurfaceSchema.optional(),
  rough: sketchRoughSchema.nullable().optional().describe("可选 Rough.js 手绘外观；仅矩形、椭圆、线条、箭头，保持原几何与位置；null 关闭，保留原材质"),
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
  .refine(shape=>!(shape.image||shape.vector)||(shape.kind==="rect"&&!shape.rough&&!(shape.image&&shape.vector)),
    {message:"矢量与图片需要独立的矩形图层"})
  .refine(shape => shape.kind==="text" || [shape.font,shape.fontSize,shape.fontWeight,shape.letterSpacing,shape.textAlign].every(v=>v===undefined),
    {message:"字体、字号、字重、字距和文字对齐仅适用于 text 元素",path:["font"]})
  .refine(shape=>!shape.rough||(!shape.ink&&["rect","ellipse","line","arrow"].includes(shape.kind)),{message:"手绘外观仅支持平面基础形状（不含自由笔划）",path:["rough"]})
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
export const sketchPageSchema = z.object({
  title: z.string().trim().min(1).max(80),
  anchor: sketchAnchorSchema.nullable(),
  aspect: sketchAspectSchema,
  fps: z.number().int().min(1).max(120),
  frames: z.number().int().min(2).max(14400),
  keyframes: z.array(sketchKeyframeSchema).min(1).max(24),
  motion_scripts: z.array(motionScriptSchema).max(24).optional(),
  light: sketchLightSchema.optional().describe("稿纸统一投影光源，可选；不写时旧稿保持原有投影表现"),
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

const placement={id,x:z.number(),y:z.number()};
export const siblingSchema=z.strictObject({...placement,paper:sketchPageSchema});
export const workspaceSchema=z.strictObject({...placement,others:z.array(siblingSchema).max(15)})
 .refine(w=>new Set([w.id,...w.others.map(b=>b.id)]).size===1+w.others.length,"画板 ID 重复");
export const sketchDocumentSchema=sketchPageSchema.safeExtend({workspace:workspaceSchema.optional()});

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
  from:sketchShapeSchema,to:sketchShapeSchema,background:color,light:sketchLightSchema.optional(),
}).refine(r=>r.start<r.end && r.end<14400 && r.from.id===r.shape_id && r.to.id===r.shape_id && r.from.kind===r.to.kind);
export type MotionPointer=z.infer<typeof motionPointerSchema>;
export type MotionReference=z.infer<typeof motionReferenceSchema>;
export const sketchLiveSchema=z.object({
  session:id,
  status:z.enum(["drawing","completed","stopped"]),count:z.number().int().min(0).max(48),
  frame:z.number().int().min(0).max(14399),label:z.string().max(80),changed:z.array(id).max(8),
  steps:z.array(z.object({id,label:z.string().max(80),frame:z.number().int().min(0).max(14399),digest:z.string().regex(/^[a-f0-9]{64}$/).optional()})).max(48),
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
