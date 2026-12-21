import {trends,trialRow} from "../../../shared/creative-trial";
import { readPathKickoff } from "./creative-path-brief";
import { pathNoteCount, pathSummary } from "../../../shared/creative-path-work-order";
import { describe,extract,samples,suggestions,taskText,topic } from "./lib/review-learning";
import { sampleValues } from "./lib/backup-tables";
import { type Sample } from "../../../shared/review-learning";
import { and,eq } from "drizzle-orm";
import { defineAction,type ActionsModule,type Ctx,z } from "../../../runtime/actions";
import { boardSchema,boardView,change,connectedNodes,suggestLayout,emptyPlan,newTask,nodePointer,workerPointer,phase,scopedContext,type Board,type Handoff } from "../../../shared/collaboration";
import { readImagination } from "../../../shared/project-imagination";
import * as schema from "../schema";
import { audited,BusinessError } from "./lib/audit";
import { sha256Hex,stableStringify } from "./lib/hash";

const projects=schema.projects;
const project=nodePointer.pick({project_id:true});
type Row=typeof projects.$inferSelect;

function load(ctx:Ctx,id:number){
  const row=ctx.db<typeof schema>().select().from(projects).where(eq(projects.id,id)).get();
  if(!row)throw new BusinessError("项目不存在");
  if(row.projectMode==="reverse" || (row.creativePathJson&&!row.creativePathStarted))
    throw new BusinessError("协作计划用于已启动的常规创作项目");
  const board=row.collaborationJson ? boardSchema.parse(JSON.parse(row.collaborationJson)) : emptyPlan(suggestLayout(row.goal));
  return {row,board};
}
function find(board:Board,id:string){
  const node=board.nodes.find(n=>n.id===id);
  if(!node)throw new BusinessError("协作节点不存在");
  return node;
}
const digest=(v:unknown)=>sha256Hex(stableStringify(v));

// Only explicitly linked final texts cross a node boundary. Never pass an upstream prompt or a whole board.
export function evaluate(row:Row,board:Board){
  const brief=readImagination(row.imaginationJson);
  const views=new Map<string,{context:Handoff;token:string;waiting:string[];signature:string;status:z.infer<typeof boardView>["states"][number]["status"]}>();
  const ordered=[...board.nodes].sort((a,b)=>phase[a.role]-phase[b.role]);
  for(const n of ordered){
    const inputs:Handoff["inputs"]=[],waiting:string[]=[];
    for(const id of n.inputs){
      const source=find(board,id);
      if(views.get(id)?.status!=="done" || !source.result)waiting.push(id);
      else inputs.push({id,title:source.title,text:source.result.text});
    }
    const context:Handoff={role:n.role,task:n.title,instruction:n.instruction,constraints:brief.constraints,inputs,
      ...(n.include_goal && {goal:row.goal}),
      ...(n.include_references && {references:brief.references}),
      ...(n.include_intent && brief.intent && {intent:brief.intent})};
    const signature=digest([n.id,context,n.inputs,waiting]);
    const status=n.request?"revision":waiting.length?"waiting":n.result?n.result.signature===signature?"done":"stale":"ready";
    // Requests are consumed on re-submission. Their text is only visible to the target.
    if(n.request){context.feedback=n.request.note;context.prior=n.result?.text;}
    const token=digest([row.id,signature,n.request,n.result,...(n.model?[n.model]:[])]);
    views.set(n.id,{context,signature,status,token,waiting});
  }
  return views;
}
function view(ctx:Ctx,row:Row,board:Board){
  const brief=readImagination(row.imaginationJson);
  const views=evaluate(row,board);
  const local=samples(ctx,row.id);
  const learned=local.flatMap(s=>s.outcome==="pending"?[]:[{node:s.node,detector:s.detector,model:s.model,outcome:s.outcome}]);
  const rechecks=local.flatMap(s=>{
    const target=board.nodes.find(n=>n.id===s.node);
    if(!target||s.outcome!=="pending"||s.revision!==target.previous?.revision)return [];
    const ready=views.get(s.node)?.status==="done"&&target.result?.signature===target.previous.signature;
    return [{...describe(s.detector),target:s.node,revision:s.revision,model:s.model,ready}];
  });
  return {rechecks,learned,project_id:row.id,name:row.name,goal:row.goal,intent:brief.intent,intent_revision:brief.revision,board,
    states:board.nodes.map(({id})=>({id,status:views.get(id)!.status}))};
}
function modify(ctx:Ctx,row:Row,board:Board,op:z.infer<typeof change>,updates:Sample[]){
  if(op.kind!=="submit" && op.expected_revision!==board.revision)throw new BusinessError("协作计划已更新，请刷新后重试");
  if(op.kind==="plan"){
    if(board.revision||row.collaborationJson)throw new BusinessError("已有协作计划，不能覆盖，请在现有计划中调整分支");
    if(op.layout==="chapters"&&!op.chapters)throw new BusinessError("请提供至少两个章节标题");
    return boardSchema.parse({...emptyPlan(op.layout,op.chapters),revision:1});
  }
  if(op.kind==="add"){
    if(op.role==="human" || op.role==="director")throw new BusinessError("每个计划只需一个导演和确认节点");
    const id="branch-"+(board.revision+1);
    const node=newTask(id,op.role,op.title,phase[op.role]===2&&board.nodes.some(n=>n.id==="direction")?["direction"]:[]);
    board.nodes.push(node);
    board.nodes.sort((a,b)=>phase[a.role]-phase[b.role]);
  }else{
    const n=find(board,op.node_id);
    if(op.kind==="configure"){
      Object.assign(n,op.settings);
    }
    if(op.kind==="discount"){
      const v=evaluate(row,board).get(n.id)!;
      if(n.role==="idea"||n.role==="human"||v.status!=="done"||(n.result?.model??"")!==(n.model??""))
        throw new BusinessError("只能评价当前模型已交稿的检查项");
      const text=taskText(v.context);
      if(!suggestions(ctx,text,n.role,n.model).checks.some(c=>c.id===op.detector)||
        samples(ctx,row.id).some(s=>s.node===n.id&&s.detector===op.detector&&s.model===(n.model??"")))
        throw new BusinessError("请核对当前检查项及已有的学习记录");
      updates.push({project:row.id,node:n.id,role:n.role,model:n.model??"",topic:topic(text),
        revision:board.revision+1,detector:op.detector,outcome:op.outcome});
    }
    if(op.kind==="assess"){
      const prior=samples(ctx,row.id).find(s=>s.node===n.id&&s.model===op.model&&s.detector===op.detector&&s.outcome==="pending");
      if(!prior||prior.outcome!=="pending"||prior.revision!==op.source_revision||
        n.previous?.revision!==op.source_revision||!n.result||n.previous.signature!==n.result.signature||evaluate(row,board).get(n.id)?.status!=="done")
        throw new BusinessError("请使用已重新交稿的当前复核项");
      if(op.outcome==="helped"&&prior.before===digest(n.result.text))
        throw new BusinessError("交稿未改变，不能确认修正有效");
      updates.push({...prior,outcome:op.outcome});
    }
    if(op.kind==="remove"){
      if(!n.id.startsWith("branch-"))throw new BusinessError("只能移除新增分支");
      if(board.nodes.some(s=>s.inputs.includes(n.id)||s.request?.from===n.id))throw new BusinessError("请先断开分支的下游连线或完成返工");
      board.nodes=board.nodes.filter(s=>s!==n);
    }
    if(op.kind==="request"){
      if(n.role!=="review"||!n.inputs.includes(op.target))throw new BusinessError("仅可退回本节点收到的成果");
      const target=find(board,op.target);
      if(evaluate(row,board).get(target.id)?.status!=="done")throw new BusinessError("请先取得该节点的有效成果");
      const role=target.role;
      const revision=board.revision+1;
      const ids=op.detectors??extract(op.note);
      if(role!=="idea"&&role!=="human"&&target.result&&ids.length){
        const text=taskText(evaluate(row,board).get(target.id)!.context);
        for(const detector of new Set(ids))updates.push({project:row.id,node:target.id,role,
          model:target.result.model??"",topic:topic(text),revision,detector,
          outcome:"pending",before:digest(target.result.text)});
        target.previous={signature:target.result.signature,text:target.result.text,note:op.note,revision};
      }else delete target.previous;
      target.request={from:n.id,note:op.note,at:new Date().toISOString()};
    }
    if(op.kind==="submit"){
      const snapshot=evaluate(row,board).get(n.id)!;
      if(snapshot.token!==op.token)throw new BusinessError("本节点或上游已变化，请重新读取交接内容");
      if(snapshot.waiting.length)throw new BusinessError("仍在等待上游成果");
      n.result={...(n.model&&{model:n.model}),text:op.text,at:new Date().toISOString(),signature:snapshot.signature};
      delete n.request;
    }
  }
  board.revision++;
  return boardSchema.parse(board);
}
export function firstTrialNode(ctx:Ctx,id:number){
  const {row,board}=load(ctx,id);
  const states=evaluate(row,board);
  const connected=connectedNodes(board);
  const eligible=board.nodes.filter(n=>connected.has(n.id)&&n.role!=="human"&&!states.get(n.id)!.waiting.length);
  return (eligible.find(n=>!n.result)||eligible[0])?.id;
}

export async function readWorker(ctx:Ctx,args:z.infer<typeof workerPointer>){
  const {row,board}=load(ctx,args.project_id);
  const node=find(board,args.node_id);
  const {context,token,waiting}=evaluate(row,board).get(node.id)!;
  if(context.role==="human"||waiting.length){
    if(args.trial)throw new BusinessError("人工确认或等待中的节点不能试演");
    return {context,token,waiting};
  }
  const idea=context.role==="idea";
  if(!idea&&row.creativePathGroupId){
    const kickoff=await readPathKickoff(ctx,row.id);
    if(kickoff){
      const summary=pathSummary(kickoff.work_order,kickoff.brief_revision);
      if(node.role!=="director"&&node.role!=="review"){
        summary.tasks=summary.tasks.filter(t=>!t.uses.length||t.uses.includes(node.role==="sound"?"music":"studio"));
      }
      if(summary.tasks.length||pathNoteCount(kickoff.work_order))context.creative_path=summary;
    }
  }
  const text=taskText(context);
  const {checks,stats}=context.role==="idea"?{checks:[],stats:[]}:suggestions(ctx,text,context.role,node.model);
  const meta={token,waiting,candidates:checks,review_stats:stats};
  const references=readImagination(row.imaginationJson).references;
  if(args.trial){
    // Optional sources are the sole difference. Keep the goal, required inputs and constraints.
    const {factor,side}=args.trial;
    delete context.references;
    const variant={...context};
    if(factor==="reference"){
      if(!references.trim())throw new BusinessError("请先填写项目参考说明，明确要求应另填在约束中");
      variant.references=references;
    }else if(factor==="review"){
      if(!checks.length)throw new BusinessError("当前节点没有适用的审查问题");
      variant.review_checks=checks.slice(0,1);
    }else variant.explore=true;
    const trial_key=digest([row.id,node.id,token,factor,context,variant]);
    return {...meta,trial_key,context:side==="base"?context:variant};
  }
  const model=node.model??"",group=topic(text);
  const table=schema.creativeTrials;
  const records=model ? ctx.db<typeof schema>().select({json:table.recordJson}).from(table)
    .where(eq(table.profile,JSON.stringify([model,group,node.role]))).all().map(r=>trialRow.parse(JSON.parse(r.json))) : [];
  const history=trends(records,model,group,context.role);
  const signal=(key:string)=>node.adaptive?history.find(h=>h.factor===key)?.signal:"unknown";
  // Advisory material never invalidates an already submitted deliverable.
  const evidence=checks.find(c=>stats.some(m=>m.id===c.id&&m.matched>0&&m.matched>m.discounted));
  if(context.role==="review"&&checks.length)context.review_checks=checks;
  else if(checks.length&&signal("review")!=="less"&&(evidence||signal("review")==="more"))
    context.review_checks=[evidence??checks[0]!];
  if(!node.request&&node.adaptive){
    // An explicit reference selection always wins. Auto may fill only the optional slot.
    if(!context.references&&references&&signal("reference")==="more")context.references=references;
    if(signal("explore")==="more"&&!context.references&&!context.review_checks)context.explore=true;
  }
  return {...meta,context,trends:history};
}

export const collaborationActions={
  getCollaborationBoard:defineAction({
    description:"view=next 只看当前可处理节点，传 view=compact 只读节点编号、名称与进度。默认返回项目总览与协作计划。未配置时返回可编辑的建议排期，不会启动任务。",
    request:project.extend({view:z.enum(["next","compact","full"]).optional()}),
    response:boardView.or(z.strictObject({revision:z.number(),nodes:z.array(boardView.shape.states.element.extend({title:z.string()}))})),
    async handler(ctx,args){
      const {row,board}=load(ctx,args.project_id);
      if(args.view==="compact"||args.view==="next"){
        const states=evaluate(row,board);
        const connected=connectedNodes(board);
        const nodes=board.nodes.filter(({id})=>{
          const state=states.get(id)!;
          return args.view!=="next"||(connected.has(id)&&!state.waiting.length&&state.status!=="done");
        });
        return {revision:board.revision,nodes:nodes.map(({id,title})=>({id,title,status:states.get(id)!.status}))};
      }
      return view(ctx,row,board);
    },
  }),
  getCollaborationContext:defineAction({
    description:"为单个协作分支读取获选的交稿及约束。review_checks 是自查问题，先独立构思再按需参考，交接只传 context。waiting 为空时可用 token 提交成果。",
    request:workerPointer,response:scopedContext,
    handler:readWorker,
  }),
  changeCollaborationBoard:defineAction({
    description:"未启动的建议计划可用 plan 选布局，chapters 接收章节标题。调整分支、交稿或返工。request 提取待复核项，人工比对前后稿后用 assess 评价，discount 降低冗余提醒，forget 撤销样本。",
    request:project.extend({change}),response:boardView,
    async handler(ctx,args){
      return audited(ctx,{module:"project",action:"编辑协作计划",targetType:"project",targetId:args.project_id},async()=>{
        const {row,board}=load(ctx,args.project_id);
        const updates:Sample[]=[];
        const next=modify(ctx,row,board,args.change,updates);
        ctx.db<typeof schema>().transaction(tx=>{
          const updated=tx.update(projects).set({collaborationJson:JSON.stringify(next),updatedAt:new Date()})
            .where(and(eq(projects.id,row.id),eq(projects.collaborationJson,row.collaborationJson),
            eq(projects.imaginationJson,row.imaginationJson),eq(projects.goal,row.goal))).returning({id:projects.id}).get();
          if(!updated)throw new BusinessError("项目已更新，请重新读取");
          const t=schema.reviewLearning;
          const op=args.change;
          if(op.kind==="request"||op.kind==="remove"){
            const target=op.kind==="remove"?op.node_id:op.target;
            tx.delete(t).where(and(eq(t.projectId,row.id),eq(t.nodeId,target),
              op.kind==="request"?eq(t.pending,1):undefined)).run();
          }
          if(op.kind==="assess"||op.kind==="forget"){
            const deleted=tx.delete(t).where(and(eq(t.projectId,row.id),eq(t.nodeId,op.node_id),
              eq(t.model,op.model),eq(t.detector,op.detector),eq(t.pending,Number(op.kind==="assess"))))
              .returning({id:t.projectId}).get();
            if(!deleted)throw new BusinessError("该样本已失效");
          }
          for(const sample of updates){
            const data=sampleValues(sample);
            tx.insert(t).values(data).onConflictDoUpdate({
              target:[t.projectId,t.nodeId,t.detector,t.model,t.pending],set:{sampleJson:data.sampleJson,topic:data.topic},
            }).run();
          }
        });
        ctx.invalidateQueries();
        return view(ctx,row,next);
      },()=>({detail:args.change.kind}));
    },
  }),
} satisfies ActionsModule;
