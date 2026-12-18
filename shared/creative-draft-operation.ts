import { z } from "zod";
import { designId } from "./design-space";
import { sketchDocumentSchema } from "./design-sketch";
import { storyEnvironmentInputSchema } from "./story-environment";
import { storyStageOperationsSchema } from "./story-stage";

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
 z.strictObject({kind:z.literal("put_sketch"),expected_revision:rev,expected_sketch_revision:id.nullable(),sketch_id:designId,sketch:sketchDocumentSchema}),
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
}).refine(value=>value.intent==="read"?!value.edit&&(!value.scene_id||value.target==="storyboard")&&(!value.sketch_id||value.target==="canvas")
   :!!value.edit&&allowedTarget[value.edit.kind]===value.target&&
      (!value.scene_id||(value.edit.kind==="update_scene"&&value.scene_id===value.edit.scene_id))&&
      (!value.sketch_id||(value.edit.kind==="put_sketch"&&value.sketch_id===value.edit.sketch_id)),
 "只读请求不带 edit；修改请求必须传入与目标一致的单项操作");
export const creativeDraftResultSchema=z.strictObject({
 project_id:id,target,revision:rev,applied:z.boolean(),
 locator:z.strictObject({
  fps:z.number().positive(),version_id:id.nullable().optional(),version_no:rev.optional(),scene_id:id.optional(),scene_revision:sceneDraftRevisionSchema.optional(),
  sketch_id:designId.optional(),sketch_revision:id.optional(),stage_revision:rev.optional(),storyboard_hash:sceneDraftRevisionSchema.optional(),
 }),
 state:z.record(z.string(),z.unknown()).optional(),
});
export type CreativeDraftResult=z.infer<typeof creativeDraftResultSchema>;
