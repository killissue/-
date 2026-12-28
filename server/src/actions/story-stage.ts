import {and,eq} from "drizzle-orm";
import {z,defineAction,type Ctx} from "../../../runtime/actions";
import {applyStoryStageOperations,createEmptyStoryStage,storyStageOperationsSchema,storyStageSchema,type StoryStage} from "../../../shared/story-stage";
import {buildStoryEnvironment,storyEnvironmentInputSchema} from "../../../shared/story-environment";
import * as schema from "../schema";
import { verifyStoryModelBindings } from "./lib/story-models";
import {audited,BusinessError} from "./lib/audit";

const address=z.strictObject({project_id:z.number().int().positive()});
const version=z.number().int().nonnegative();
const write=address.extend({expected_revision:version});
const response=z.strictObject({revision:version,stage:storyStageSchema});
const conflict=()=>new BusinessError("剧情影棚已有新修订，请重新读取场景后再提交");
export async function readStoryStage(ctx:Ctx,projectId:number){
 const db=ctx.db<typeof schema>();
 const [project]=await db.select({id:schema.projects.id}).from(schema.projects).where(eq(schema.projects.id,projectId));
 if(!project)throw new BusinessError("项目不存在");
 const table=schema.projectStoryStages;
 const [row]=await db.select().from(table).where(eq(table.projectId,projectId));
 return row?{revision:row.revision,stage:storyStageSchema.parse(JSON.parse(row.stageJson))}:{revision:0,stage:createEmptyStoryStage()};
}
async function save(ctx:Ctx,projectId:number,previous:Awaited<ReturnType<typeof readStoryStage>>,stage:StoryStage){
 verifyStoryModelBindings(ctx,projectId,previous.stage,stage);
 const stageJson=JSON.stringify(stage);
 if(previous.revision>0&&stageJson===JSON.stringify(previous.stage))return previous;
 const revision=previous.revision+1;
 if(!Number.isSafeInteger(revision))throw new BusinessError("剧情影棚修订号已达上限");
 const db=ctx.db<typeof schema>(),table=schema.projectStoryStages, values={revision,stageJson};
 const updated=await(previous.revision===0
   ?db.insert(table).values({projectId,...values}).onConflictDoNothing({target:table.projectId}).returning({revision:table.revision})
   :db.update(table).set(values).where(and(eq(table.projectId,projectId),eq(table.revision,previous.revision))).returning({revision:table.revision}));
 if(!updated.length)throw conflict();
 ctx.invalidateQueries(["getStoryStage"]);
 return {revision,stage};
}
export const storyStageActions={
 getStoryStage: defineAction({
   readOnly: true,description:"读取项目的当前剧情影棚、修订、演员与道具、表演点和镜头；位置单位为米，角度为度，时间为秒；kind=model 的对象绑定原始 GLB 资源 ID、ref、sha256、bytes。",request:address,response,handler:(ctx,args)=>readStoryStage(ctx,args.project_id)}),
 saveStoryStage:defineAction({
  description:"用当前修订号保存完整剧情影棚。AI 局部改动优先用 patchStoryStage。",
  request:write.extend({stage:storyStageSchema}),response,
  handler:(ctx,args)=>audited(ctx,{module:"剧情影棚",action:"保存场景",targetType:"project",targetId:args.project_id},async()=>{
   const before=await readStoryStage(ctx,args.project_id);if(before.revision!==args.expected_revision)throw conflict();return save(ctx,args.project_id,before,args.stage);
  }),
 }),
 patchStoryStage:defineAction({
  description:"按稳定对象 ID 和秒数原子化编辑剧情影棚；匹配当前修订才保存，未指明的对象、镜头和表演不变。模型先用 resources --id <资源ID> --level 3 取得原件 ref、sha256、bytes，add_object kind=model，model.resource_id 为资源 ID；scale 是原件米制倍率，set_object_key 可带 scale。表情为独立 face 轨；update_object 设置 face，set_face_key/remove_face_key 只编辑表情时间点，模型 face.binding 必须绑定原件指纹与实际 morph target。内置演员可用 update_object.actor_look(kind=line-art,ink,stroke) 切换原生三维清线；character 可选 human/cat，surface 可选 flat/cel；基础几何 surface_profile 可选 kind=cel 与 wood/water/fabric 等材质角色；null 恢复原材质。标准原点至 +Y 一米的 GLB 连接段可设 span.from_id/to_id 和局部 from_anchor/to_anchor；在本体物理和接触求值后自动确定线段姿态，非绳索物理。",
  request:write.extend({operations:storyStageOperationsSchema}),response,
  handler:(ctx,args)=>audited(ctx,{module:"剧情影棚",action:"定向修改场景",targetType:"project",targetId:args.project_id},async()=>{
   const before=await readStoryStage(ctx,args.project_id);if(before.revision!==args.expected_revision)throw conflict();
   return save(ctx,args.project_id,before,applyStoryStageOperations(before.stage,args.operations));
  }),
 }),
 buildStoryStageEnvironment:defineAction({
  description:"在剧情影棚生成可编辑的空影棚、室内或街巷布景及自动机位。默认只返回预案；apply:true 只保存到尚未编排的项目，绝不覆盖已有场景。props 最多 20 个自定义基础道具，ID 唯一且不使用 set- 前缀；基点坐标 X/Z −12～12 m、Y 0～6 m，尺寸 0.05～6 m。lighting 可选 day/dusk/night，默认 day。",
  request:write.extend(storyEnvironmentInputSchema.shape).extend({apply:z.boolean().default(false)}),
  response:response.extend({applied:z.boolean()}),
  async handler(ctx,args){
   const proposal=storyEnvironmentInputSchema.safeParse({preset:args.preset,title:args.title,lighting:args.lighting,props:args.props});
   if(!proposal.success)throw new BusinessError(proposal.error.issues[0]?.message??"布景参数无效");
   const plan=async()=>{
    const before=await readStoryStage(ctx,args.project_id);
    if(before.revision!==args.expected_revision)throw conflict();
    return {before,stage:buildStoryEnvironment(proposal.data)};
   };
   if(!args.apply){
    const {before,stage}=await plan();
    return {revision:before.revision,stage,applied:false};
   }
   return audited(ctx,{module:"剧情影棚",action:"搭建布景",targetType:"project",targetId:args.project_id},async()=>{
    const {before,stage}=await plan();
    if(before.revision!==0&&JSON.stringify(before.stage)!==JSON.stringify(createEmptyStoryStage()))
     throw new BusinessError("项目已有已保存的剧情场景；可预览新布景，但不能直接覆盖。");
    return {...await save(ctx,args.project_id,before,stage),applied:true};
   });
  },
 }),
};
