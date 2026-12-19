import { and,eq } from "drizzle-orm";
import { defineAction,type ActionsModule,type Ctx,z } from "../../../runtime/actions";
import { boardSchema,boardView,change,emptyPlan,newTask,nodePointer,phase,scopedContext,type Board,type Handoff } from "../../../shared/collaboration";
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
  const board=row.collaborationJson ? boardSchema.parse(JSON.parse(row.collaborationJson)) : emptyPlan();
  return {row,board};
}
function find(board:Board,id:string){
  const node=board.nodes.find(n=>n.id===id);
  if(!node)throw new BusinessError("协作节点不存在");
  return node;
}
const digest=(v:unknown)=>sha256Hex(stableStringify(v));

// Only explicitly linked final texts cross a node boundary. Never pass an upstream prompt or a whole board.
function evaluate(row:Row,board:Board){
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
    const token=digest([row.id,signature,n.request,n.result]);
    views.set(n.id,{context,signature,status,token,waiting});
  }
  return views;
}
function view(row:Row,board:Board){
  const brief=readImagination(row.imaginationJson);
  const views=evaluate(row,board);
  return {project_id:row.id,name:row.name,goal:row.goal,intent:brief.intent,intent_revision:brief.revision,board,
    states:board.nodes.map(({id})=>({id,status:views.get(id)!.status}))};
}
function modify(row:Row,board:Board,op:z.infer<typeof change>){
  if(op.kind!=="submit" && op.expected_revision!==board.revision)throw new BusinessError("协作计划已更新，请刷新后重试");
  if(op.kind==="add"){
    if(op.role==="human" || op.role==="director")throw new BusinessError("每个计划只需一个导演和确认节点");
    const id="branch-"+(board.revision+1);
    const node=newTask(id,op.role,op.title,phase[op.role]===2?["direction"]:[]);
    board.nodes.push(node);
    board.nodes.sort((a,b)=>phase[a.role]-phase[b.role]);
  }else{
    const n=find(board,op.node_id);
    if(op.kind==="configure")Object.assign(n,op.settings);
    if(op.kind==="remove"){
      if(!n.id.startsWith("branch-"))throw new BusinessError("只能移除新增分支");
      if(board.nodes.some(s=>s.inputs.includes(n.id)||s.request?.from===n.id))throw new BusinessError("请先断开分支的下游连线或完成返工");
      board.nodes=board.nodes.filter(s=>s!==n);
    }
    if(op.kind==="request"){
      if(n.role!=="review"||!n.inputs.includes(op.target))throw new BusinessError("仅可退回本节点收到的成果");
      const target=find(board,op.target);
      if(evaluate(row,board).get(target.id)?.status!=="done")throw new BusinessError("请先取得该节点的有效成果");
      target.request={from:n.id,note:op.note,at:new Date().toISOString()};
    }
    if(op.kind==="submit"){
      const snapshot=evaluate(row,board).get(n.id)!;
      if(snapshot.token!==op.token)throw new BusinessError("本节点或上游已变化，请重新读取交接内容");
      if(snapshot.waiting.length)throw new BusinessError("仍在等待上游成果");
      n.result={text:op.text,at:new Date().toISOString(),signature:snapshot.signature};
      delete n.request;
    }
  }
  board.revision++;
  return boardSchema.parse(board);
}
export const collaborationActions={
  getCollaborationBoard:defineAction({
    description:"项目总览与协作计划。未配置时返回可编辑的建议排期，不会启动任务。",
    request:project,response:boardView,
    async handler(ctx,args){const {row,board}=load(ctx,args.project_id);return view(row,board);},
  }),
  getCollaborationContext:defineAction({
    description:"为单个协作分支读取获选的上游交稿及明确约束。waiting 为空时可用 token 提交成果。",
    request:nodePointer,response:scopedContext,
    async handler(ctx,args){
      const {row,board}=load(ctx,args.project_id);
      const {context,token,waiting}=evaluate(row,board).get(find(board,args.node_id).id)!;
      return {context,token,waiting};
    },
  }),
  changeCollaborationBoard:defineAction({
    description:"调整协作分支与输入，按独立节点 token 交稿或定向返工。不会覆盖冻结执行单。",
    request:project.extend({change}),response:boardView,
    async handler(ctx,args){
      return audited(ctx,{module:"project",action:"编辑协作计划",targetType:"project",targetId:args.project_id},async()=>{
        const {row,board}=load(ctx,args.project_id);
        const next=modify(row,board,args.change);
        const updated=ctx.db<typeof schema>().update(projects).set({collaborationJson:JSON.stringify(next),updatedAt:new Date()})
          .where(and(eq(projects.id,row.id),eq(projects.collaborationJson,row.collaborationJson),
            eq(projects.imaginationJson,row.imaginationJson),eq(projects.goal,row.goal))).returning({id:projects.id}).get();
        if(!updated)throw new BusinessError("项目已更新，请重新读取");
        ctx.invalidateQueries();
        return view(row,next);
      },()=>({detail:args.change.kind}));
    },
  }),
} satisfies ActionsModule;
