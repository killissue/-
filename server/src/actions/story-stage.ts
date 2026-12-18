import {and,eq} from "drizzle-orm";
import {z,defineAction,type Ctx} from "../../../runtime/actions";
import {applyStoryStageOperations,createEmptyStoryStage,storyStageOperationsSchema,storyStageSchema,type StoryStage} from "../../../shared/story-stage";
import * as schema from "../schema";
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
 getStoryStage:defineAction({description:"读取项目的当前剧情影棚、修订、演员与道具、表演点和镜头；位置单位为米，角度为度，时间为秒。",request:address,response,handler:(ctx,args)=>readStoryStage(ctx,args.project_id)}),
 saveStoryStage:defineAction({
  description:"用当前修订号保存完整剧情影棚。AI 局部改动优先用 patchStoryStage。",
  request:write.extend({stage:storyStageSchema}),response,
  handler:(ctx,args)=>audited(ctx,{module:"剧情影棚",action:"保存场景",targetType:"project",targetId:args.project_id},async()=>{
   const before=await readStoryStage(ctx,args.project_id);if(before.revision!==args.expected_revision)throw conflict();return save(ctx,args.project_id,before,args.stage);
  }),
 }),
 patchStoryStage:defineAction({
  description:"按稳定对象 ID 和秒数原子化编辑剧情影棚；匹配当前修订才保存，未指明的对象、镜头和表演不变。",
  request:write.extend({operations:storyStageOperationsSchema}),response,
  handler:(ctx,args)=>audited(ctx,{module:"剧情影棚",action:"定向修改场景",targetType:"project",targetId:args.project_id},async()=>{
   const before=await readStoryStage(ctx,args.project_id);if(before.revision!==args.expected_revision)throw conflict();
   return save(ctx,args.project_id,before,applyStoryStageOperations(before.stage,args.operations));
  }),
 }),
};
