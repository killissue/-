import {and,eq} from "drizzle-orm";
import {defineAction,z,type ActionsModule,type Ctx} from "../../../runtime/actions";
import {factor,judgement,trialRow,videoPair,type TrialRow} from "../../../shared/creative-trial";
import {handoff,nodeId,outcomeText,versionKey} from "../../../shared/collaboration";
import {modelProfile} from "../../../shared/review-learning";
import {checkSpan} from "../../../shared/live-preview";
import {firstTrialNode,readWorker} from "./collaboration";
import {taskText,topic} from "./lib/review-learning";
import {parseRunBatches} from "./lib/run";
import {trialValues} from "./lib/backup-tables";
import {verifiesDraft} from "./lib/trial-proof";
import {audited,BusinessError} from "./lib/audit";
import {sha256Hex,stableStringify} from "./lib/hash";
import * as schema from "../schema";

const project=z.strictObject({project_id:z.number().int().positive()});
const t=schema.creativeTrials;
const hash=(v:unknown)=>sha256Hex(stableStringify(v));
const textPair=z.strictObject({
  node:nodeId,key:versionKey,base:outcomeText,variant:outcomeText,
  proofs:z.tuple([z.string().uuid(),z.string().uuid()]).optional(),
  timings:z.tuple([z.number().int().nonnegative(),z.number().int().nonnegative()]).optional(),
});
const request=project.extend({vote:judgement,source:z.discriminatedUnion("type",[
  textPair.extend({type:z.literal("text")}),
  z.strictObject({type:z.literal("video"),clip:videoPair,model:modelProfile}),
])});
async function record(ctx:Ctx,{project_id:pid,source,vote}:z.infer<typeof request>){
  const db=ctx.db<typeof schema>();
  const common={...vote,project:pid,at:new Date().toISOString()};
  let data:Omit<TrialRow,"id">;
  if(source.type==="text"){
    if(vote.factor==="version")throw new BusinessError("文字试演需要指定唯一对照因素");
    const ptr={project_id:pid,node_id:source.node,trial:{side:"base" as const,factor:vote.factor}};
    const current=await readWorker(ctx,ptr);
    if(!("trial_key" in current)||current.trial_key!==source.key||current.context.role==="human")
      throw new BusinessError("交接已变化，请重新对照");
    const row=db.select({raw:schema.projects.collaborationJson}).from(schema.projects).where(eq(schema.projects.id,pid)).get();
    const nodes=row?.raw?JSON.parse(row.raw).nodes:[];
    const model=nodes.find((n:{id:string})=>n.id===source.node)?.model??"";
    const {proofs,key,base,variant,timings}=source;
    if(proofs&&(!verifiesDraft(proofs[0],key,"base",base)||!verifiesDraft(proofs[1],key,"variant",variant)))
      throw new BusinessError("起草记录已失效或稿件已改变");
    if(base===variant&&vote.preference!=="tie"&&vote.preference!=="neither")
      throw new BusinessError("两稿完全相同，请选择平局或都不用");
    data={...common,model,role:current.context.role,node:source.node,source:proofs?"draft":"manual",
      topic:topic(taskText(current.context)),base_hash:hash(base),variant_hash:hash(variant),context_hash:key,
      ...(timings&&proofs&&{base_ms:timings[0],variant_ms:timings[1]})};
  }else{
    const {clip}=source;
    const run=db.select().from(schema.runs).where(and(eq(schema.runs.id,clip.run_id),eq(schema.runs.projectId,pid))).get();
    if(!run)throw new BusinessError("执行单不属于当前项目");
    const batches=parseRunBatches(run.batchesJson);
    for(const side of [clip.base,clip.variant]){
      if(!batches.some(b=>b.id===side.batch&&b.outputs.some(o=>o.ref===side.ref&&/\.mp4$/i.test(o.ref))))
        throw new BusinessError("视频必须来自当前执行单的已登记批次");
    }
    const pack=JSON.parse(run.taskPackJson);
    if(clip.base.ref===clip.variant.ref||clip.fps!==pack.fps)throw new BusinessError("请用同一时间轴上的两份不同视频");
    const scenes:Array<{dur:number}>=pack.scenes??[];
    let start=0;
    const valid=scenes.some(scene=>{
      const from=start;start+=scene.dur;
      return clip.start>=from&&clip.end<=start;
    });
    if(!valid)throw new BusinessError("对照区间须在同一冻结镜头内");
    checkSpan(clip,start,clip.fps);
    data={...common,role:"video",source:"video",node:"",model:source.model,clip,
      topic:topic(String(pack.project?.goal??pack.title??"")),base_hash:hash(clip.base),variant_hash:hash(clip.variant),
      context_hash:hash([clip.run_id,clip.start,clip.end,clip.fps])};
  }
  const id=hash([pid,data.context_hash,data.factor,data.criterion,data.base_hash,data.variant_hash]);
  const result=trialRow.parse({...data,id});
  const added=db.insert(t).values(trialValues(result)).onConflictDoNothing().returning({id:t.id}).get();
  if(!added)throw new BusinessError("该对照已评价，修改前请先撤销");
  ctx.invalidateQueries();
  return result;
}

export const creativeTrialActions={
  listCreativeTrials:defineAction({
    description:"读取本项目的独立盲评记录，不包含其他项目的稿件。",
    request:project,response:z.object({items:z.array(trialRow),hint:z.string().optional()}),
    async handler(ctx,{project_id}){
      const items=ctx.db<typeof schema>().select().from(t).where(eq(t.projectId,project_id)).all()
        .map(r=>trialRow.parse(JSON.parse(r.recordJson))).sort((a,b)=>b.at.localeCompare(a.at));
      return {items,...(!items.length&&{hint:"仅显示已投票记录。常规项目调用 prepareCreativeTrial，只传 project_id 即可准备首个可用节点。视频请从修改前后进入片段盲评。"})};
    },
  }),
  recordCreativeTrial:defineAction({
    description:"文字对照先用 prepareCreativeTrial 获取 source，再填 base 和 variant 正文并提交实际 vote。登记用户对一次同题创作或已登记同镜头视频的实际选择。手动稿和视频仅用于复盘。",
    request,response:trialRow,
    async handler(ctx,args){
      return audited(ctx,{module:"project",action:"登记创作对照",targetType:"project",targetId:args.project_id},
        ()=>record(ctx,args),r=>({detail:r.factor+" · "+r.preference}));
    },
  }),
  removeCreativeTrial:defineAction({
    description:"撤销本项目中的一条盲评，不改执行单和已提交的成果。",
    request:project.extend({id:versionKey}),response:z.object({removed:z.boolean()}),
    async handler(ctx,{project_id,id}){
      return audited(ctx,{module:"project",action:"撤销创作对照",targetType:"project",targetId:project_id},async()=>{
        const removed=!!ctx.db<typeof schema>().delete(t).where(and(eq(t.id,id),eq(t.projectId,project_id))).returning({id:t.id}).get();
        if(removed)ctx.invalidateQueries();
        return {removed};
      });
    },
  }),
  prepareCreativeTrial: defineAction({
    readOnly: true,
    description:"读取同题对照的两份独立交接，默认选择可用节点和局部构思。不会生成稿件或登记投票。可用 getCollaborationBoard 的 compact 视图选节点。",
    request:project.extend({node_id:nodeId.optional(),factor:factor.optional()}),
    response:z.object({project_id:z.number(),token:versionKey,factor,base:handoff,variant:handoff,
      source:z.object({type:z.literal("text"),node:nodeId,key:versionKey}),next:z.string()}),
    async handler(ctx,args){
      const {project_id}=args;
      const node_id=args.node_id??firstTrialNode(ctx,project_id);
      if(!node_id)throw new BusinessError("没有就绪的协作节点，请先查看协作计划");
      const kind=args.factor??"explore";
      const read=(side:"base"|"variant")=>readWorker(ctx,{project_id,node_id,trial:{factor:kind,side}});
      const [a,b]=await Promise.all([read("base"),read("variant")]);
      if(!("trial_key" in a)||!("trial_key" in b)||!a.trial_key||a.trial_key!==b.trial_key||a.token!==b.token)
        throw new BusinessError("交接已变动，请重新准备对照");
      return {project_id,token:a.token,factor:kind,base:a.context,variant:b.context,
        source:{type:"text" as const,key:a.trial_key,node:node_id},
        next:"分别起草并随机展示，获得真实选择后调用 recordCreativeTrial。传 project_id、补入 base 和 variant 正文的 source，以及 vote（factor 沿用本次，criterion 可用 quality，preference 为 base/variant/tie/neither，reason 可填空串）。外部稿仅供复盘。"};
    },
  }),
} satisfies ActionsModule;
