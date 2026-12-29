// New writes are strict; historical documents continue to use the permissive
// read schemas. Reuse all value constraints and document invariants rather than
// copy a second format. Current shape fields remain driven by design-sketch.
import {z} from "zod";
import {sketchShapeSchema,sketchKeyframeSchema,sketchDocumentSchema,sketchPageSchema,workspaceSchema,siblingSchema,sketchMotionSchema} from "./design-sketch";
import {annotationDesignResourcesSchema} from "./annotation-resources";
import {sketchBindingIssues} from "./sketch-scripts";
const shapeFields=sketchShapeSchema.shape;
export const sketchWriteShapeSchema=sketchShapeSchema.strict().safeExtend({
 x:shapeFields.x.describe("左上角 X，占画幅宽度百分比 0–100"),
 y:shapeFields.y.describe("左上角 Y，占画幅高度百分比 0–100"),
 w:shapeFields.w.describe("宽度占画幅宽度百分比；竖屏的 1% 宽和 1% 高不等长"),
 h:shapeFields.h.describe("高度占画幅高度百分比；单位不是像素"),
 ink:shapeFields.ink.unwrap().strict().optional(),
 motion:sketchMotionSchema.strict().safeExtend({authored:sketchMotionSchema.shape.authored.unwrap().strict().optional()}).optional(),
 locks:shapeFields.locks.strict(),
 references:shapeFields.references.unwrap().strict().safeExtend({
  resources:z.array(annotationDesignResourcesSchema.element.strict()).max(8).refine(items=>new Set(items.map(x=>x.id)).size===items.length)
 }).optional(),
});
const writeKeyframe=sketchKeyframeSchema.strict().safeExtend({
 shapes:z.array(sketchWriteShapeSchema).max(256).describe("数组顺序为从后到前的绘制/叠放顺序")
});
const writePage=sketchPageSchema.strict().safeExtend({
 fps:sketchDocumentSchema.shape.fps.describe("每秒帧数"),
 frames:sketchDocumentSchema.shape.frames.describe("总帧数；秒数乘 fps 得到帧数"),
 keyframes:z.array(writeKeyframe).min(1).max(24),
 anchor:z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("segment"),segment_id:z.string().regex(/^[a-z0-9_-]{1,80}$/i)}),
  z.strictObject({kind:z.literal("frame"),frame:z.number().int().min(0).max(10_000_000)})
 ]).nullable(),
 sections:z.array(z.strictObject({id:z.string().regex(/^[a-z0-9_-]{1,80}$/i),start:z.number().int().nonnegative(),end:z.number().int().positive()})).max(24).optional()
}).superRefine((doc,ctx)=>{
 for(const issue of sketchBindingIssues(doc))ctx.addIssue({code:"custom",path:["motion_scripts",issue.index,issue.field],message:issue.message});
});
export const sketchWriteDocumentSchema=writePage.safeExtend({
 workspace:workspaceSchema.safeExtend({others:z.array(siblingSchema.safeExtend({paper:writePage})).max(15)}).optional()
});
