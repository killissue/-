import { z } from "zod";
import { designId } from "./design-space";
import { sketchWriteDocumentSchema } from "./sketch-write-validation";
import { storyEnvironmentInputSchema } from "./story-environment";
import { storyStageOperationsSchema } from "./story-stage";
import { sketchInspectionRequestSchema, sketchInspectionSchema } from "./sketch-inspection";
import { sketchTextLayoutsSchema } from "./sketch-text-layouts";
import { sketchGroupLayoutsSchema } from "./sketch-group-layout";
import { sketchChartLayoutsSchema } from "./sketch-chart";

const id=z.number().int().positive();
const rev=z.number().int().nonnegative();
export const sceneDraftRevisionSchema=z.string().regex(/^[a-f0-9]{64}$/);
const detail=z.string().max(8000).optional();
const sceneChanges=z.strictObject({
 title:z.string().trim().min(1).max(100).optional(),intent:detail,dur_frames:z.number().int().min(0).max(100000).optional(),
 style:detail,camera:detail,motion:detail,material:detail,sound:detail,keep:detail,avoid:detail,
}).refine(value=>Object.keys(value).length>0,"至少修改一个分镜字段");
export const creativeDraftEditSchema=z.discriminatedUnion("kind",[
 z.strictObject({kind:z.literal("save_version"),expected_version_id:id.nullable(),script:z.string().min(1).max(524288).refine(value=>!!value.trim(),"文案不能为空"),change_reason:z.string().trim().min(1).max(1000)}),
 z.strictObject({kind:z.literal("sync_storyboard"),expected_version_no:id.nullable(),markdown:z.string().min(1).max(524288)}),
 z.strictObject({kind:z.literal("update_scene"),scene_id:id,expected_scene_revision:sceneDraftRevisionSchema,changes:sceneChanges}),
 z.strictObject({kind:z.literal("put_sketch"),expected_revision:rev,expected_sketch_revision:id.nullable(),sketch_id:designId,sketch:sketchWriteDocumentSchema,replace_live:z.boolean().optional().describe("仅传 true 才在精确修订号和锁约束下原子替换正在作画的草图；旧修订保留。"),text_layouts:sketchTextLayoutsSchema.optional().describe("可选场景文字排版声明；生成普通元素和原生动作脚本，在同一次整稿写入中校验保存。"),chart_layouts:sketchChartLayoutsSchema.optional().describe("可选柱状/折线图声明；数据按共同零基准生成普通可编辑元素，同一笔保存。"),group_layouts:sketchGroupLayoutsSchema.optional().describe("可选已有元素编组、平移与绑脚本；使用原画布组 ID，同一笔保存。")}),
 z.strictObject({kind:z.literal("build_environment"),expected_revision:rev,...storyEnvironmentInputSchema.shape}),
 z.strictObject({kind:z.literal("patch_stage"),expected_revision:rev,operations:storyStageOperationsSchema}),
]);
const target=z.enum(["manuscript","storyboard","canvas","studio"]);
const allowedTarget={
 save_version:"manuscript",sync_storyboard:"storyboard",update_scene:"storyboard",put_sketch:"canvas",build_environment:"studio",patch_stage:"studio",
} as const;
export const creativeDraftRequestSchema=z.strictObject({
 project_id:id,target,intent:z.enum(["read","apply"]),edit:creativeDraftEditSchema.optional(),
 scene_id:id.optional(),sketch_id:designId.optional(),
 inspection:sketchInspectionRequestSchema.optional().describe("仅画布使用：取本次保存/当前稿的真实帧姿态与量尺代理量；不请求时保持旧式回执，指定时不回整稿。"),
}).refine(value=>value.intent==="read"?!value.edit&&(!value.scene_id||value.target==="storyboard")&&(!value.sketch_id||value.target==="canvas")
   :!!value.edit&&allowedTarget[value.edit.kind]===value.target&&
      (!value.scene_id||(value.edit.kind==="update_scene"&&value.scene_id===value.edit.scene_id))&&
      (!value.sketch_id||(value.edit.kind==="put_sketch"&&value.sketch_id===value.edit.sketch_id)),
 "只读请求不带 edit；修改请求必须传入与目标一致的单项操作")
 .refine(v=>!v.inspection||v.target==="canvas","帧姿态/量尺仅用于设计画布。");
export const creativeDraftResultSchema=z.strictObject({
 project_id:id,target,revision:rev,applied:z.boolean(),
 locator:z.strictObject({
  fps:z.number().positive(),version_id:id.nullable().optional(),version_no:rev.optional(),scene_id:id.optional(),scene_revision:sceneDraftRevisionSchema.optional(),
  sketch_id:designId.optional(),sketch_revision:id.optional(),stage_revision:rev.optional(),storyboard_hash:sceneDraftRevisionSchema.optional(),
 }),
 state:z.record(z.string(),z.unknown()).optional(),
 inspection:sketchInspectionSchema.optional(),
});
export type CreativeDraftResult=z.infer<typeof creativeDraftResultSchema>;
