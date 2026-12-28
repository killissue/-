import { mandatory, frozenChecks } from "../../../../shared/creative-guidance.mjs";
import {and,desc,eq} from "drizzle-orm";
import {defineAction,z} from "../../../../runtime/actions";
import {boardSchema,connectedNodes} from "../../../../shared/collaboration";
import {readImagination} from "../../../../shared/project-imagination";
import {deliverySelection,productionHandoff,type Category,type DeliveryItem,type ProductionHandoff} from "../../../../shared/production-handoff";
import * as schema from "../../schema";
import {evaluate} from "../collaboration";
import {readPathKickoff} from "../creative-path-brief";
import {BusinessError} from "./audit";
import {sha256Hex,stableStringify} from "./hash";
import {getRunRow,parseRunBatches,snapshotInfo,workflowDelivery} from "./run";

type Project=typeof schema.projects.$inferSelect;
type Kickoff=Awaited<ReturnType<typeof readPathKickoff>>;
function suggested(id:string,text:string,material:boolean):Category{
  if(material||id==="evidence"||/^(?:仅供参考|参考资料|参考[:：])/.test(text))return "reference";
  // Only explicit directives or a measured end pause become mandatory by default.
  return /^(?:必须|务必|禁止|不得|硬性要求[:：]|(?:片尾|结尾)\s*(?:留白|静音|无声)\s*\d+(?:\.\d+)?\s*(?:秒|s)[。！! ]*$)/i.test(text)
    ?"required":"intent";
}
export function prepareDelivery(row:Project,kickoff:Kickoff):ProductionHandoff{
  const items:DeliveryItem[]=[];
  function add(source:DeliveryItem["source"],key:string,title:string,text:string,category:Category){
    if(!text.trim())return;
    const id=source+"-"+key;
    const trimmed=text.trim();
    // Long source material remains intact. Only its check name has a length limit.
    const check=trimmed.length<=200&&!trimmed.startsWith("自检 · ")&&source!=="node"
      ?trimmed:title+" ["+id+"]";
    items.push({source,id,title,text,category,check});
  }
  const brief=readImagination(row.imaginationJson);
  // Treat only standalone, clearly stated goal clauses as checks. A quoted
  // example or a general creative goal is not an acceptance contract.
  const clauses=row.goal.split(/[。！？；;\n]/).map(t=>t.trim()).filter(Boolean);
  for(const [index,clause] of clauses.entries()){
    if(/[“”「」"《》]/.test(clause)||/^(?:参考|例如|假设|比如|可选)/.test(clause))continue;
    for(const [part,text] of clause.split(/[，,]/).map(t=>t.trim()).entries()){
      if(suggested("",text,false)==="required")add("goal",index+"-"+part,"项目目标 "+(index+1)+"."+(part+1),text,"required");
    }
  }
  const lines=brief.constraints.split(/\r?\n/).map(t=>t.trim()).filter(Boolean);
  for(const [index,line] of lines.entries())add("constraint",String(index),"明确要求 "+(index+1),line,"required");
  if(brief.intent)add("intent","brief","已采用意图",brief.intent,"intent");
  if(kickoff){
    const {notes,tasks}=kickoff.work_order;
    for(const n of [...notes,...tasks]){
      const text=n.excerpt??"";
      add("card",n.id,n.title,text,suggested(n.id,text.trim(),!!n.asset||n.uses.some(u=>u.kind==="reverse")));
    }
  }
  let confirmed_revision:number|undefined,awaiting_confirmation=false;
  if(row.collaborationJson&&row.projectMode!=="reverse"){
    const board=boardSchema.parse(JSON.parse(row.collaborationJson));
    const states=evaluate(row,board);
    const approvals=board.nodes.filter(n=>n.role==="human"&&states.get(n.id)?.status==="done");
    const chosen=connectedNodes(board,approvals);
    if(approvals.length)confirmed_revision=board.revision;
    else awaiting_confirmation=board.nodes.some(n=>n.result);
    for(const n of board.nodes){
      if(!chosen.has(n.id)||!n.result||states.get(n.id)?.status!=="done")continue;
      if(n.role==="director"||n.role==="art"||n.role==="motion"||n.role==="sound")
        add("node",n.id,n.title,n.result.text,"intent");
    }
  }
  const version=sha256Hex(stableStringify([row.id,row.goal,items,awaiting_confirmation]));
  return {version,items,awaiting_confirmation,...(confirmed_revision!==undefined&&{confirmed_revision})};
}
export function selectDelivery(plan:ProductionHandoff|undefined,selection:z.infer<typeof deliverySelection>|undefined){
  if(!selection)return plan;
  if(!plan||plan.version!==selection.version)throw new BusinessError("交接内容已变化，请刷新后重新核对");
  const choices=new Map(selection.choices.map(item=>[item.id,item.category]));
  if(choices.size!==selection.choices.length||[...choices.keys()].some(id=>!plan.items.some(i=>i.id===id)))
    throw new BusinessError("交接项重复或不存在");
  for(const item of plan.items){
    if(mandatory(item)&&choices.has(item.id)&&choices.get(item.id)!=="required")
      throw new BusinessError("不能把原始必验项降为建议。要求已变更时请先更新原始要求，再重新建单："+item.title);
  }
  return {...plan,items:plan.items.map(i=>({...i,category:choices.get(i.id)??i.category}))};
}

const status=z.enum(["pending","pass","manual","fail"]);
const evidence=z.object({check:z.string(),status,ref:z.string().optional(),note:z.string().optional()});
const id=z.number().int().positive();
export const deliveryActions={
  getDeliveryBoard: defineAction({
    readOnly: true,
    description:"仅传 project_id 预览建单交接。加 run_id 只读该执行单冻结的成果、分类、验收和本批证据。items 的 check 可用于 recordBatchChecks，参考项不要求落实。旧单不回填。",
    request:z.strictObject({project_id:id,run_id:id.optional()}),
    response:z.object({plan:productionHandoff.optional(),run:z.object({
      id,batch:z.string().optional(),checks:z.array(evidence),required:z.array(z.string()),
      batches:z.number(),revisions:z.number(),elapsed_seconds:z.number().nullable(),accepted:z.boolean(),
      review:z.object({visual:z.number(),expression:z.number(),engineering:z.number()}).optional(),
    }).optional()}),
    async handler(ctx,{project_id,run_id}){
      const db=ctx.db<typeof schema>();
      if(!run_id){
        const row=db.select().from(schema.projects).where(eq(schema.projects.id,project_id)).get();
        if(!row)throw new BusinessError("找不到项目");
        return {plan:prepareDelivery(row,row.creativePathGroupId?await readPathKickoff(ctx,project_id):null)};
      }
      const run=await getRunRow(ctx,run_id);
      if(run.projectId!==project_id)throw new BusinessError("执行单不属于当前项目");
      const plan=productionHandoff.safeParse(JSON.parse(run.taskPackJson).production_handoff).data;
      const snap=snapshotInfo(run.taskPackJson);
      const required=frozenChecks(snap);
      const batches=parseRunBatches(run.batchesJson);
      const current=workflowDelivery(run,batches.at(-1));
      const results=current?.checks??[];
      const checks=[...new Set([...required,...results.map(c=>c.check)])].map(check=>{
        const c=results.find(c=>c.check===check);
        const ref=c?.evidence&&current?.outputs.some(o=>o.ref===c.evidence)?c.evidence:undefined;
        return {check,status:c?.result==="pass"&&!ref?"pending" as const:c?.result??"pending" as const,ref,note:c?.note};
      });
      const r=schema.reviews;
      const review=db.select({visual:r.scoreVisual,expression:r.scoreExpression,engineering:r.scoreEngineering})
        .from(r).where(and(eq(r.projectId,project_id),eq(r.runId,run_id))).orderBy(desc(r.id)).get();
      const elapsed_seconds=run.startedAt?Math.max(0,Math.floor(((run.finishedAt?.getTime()??Date.now())-run.startedAt.getTime())/1000)):null;
      return {plan,run:{id:run.id,batch:current?.id,checks,required,batches:batches.length,
        revisions:batches.filter(b=>b.responds_to.length>0).length,elapsed_seconds,accepted:!!current?.reviewed_at,review}};
    }
  }),
};
