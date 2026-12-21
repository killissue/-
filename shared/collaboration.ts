import {trialSetup,trend} from "./creative-trial";
import { pathSummarySchema } from "./creative-path-work-order";
import { detectorId,metrics,modelProfile,recheck,recommendations,verdict } from "./review-learning";
import { z } from "zod";

export const roles = ["idea","director","art","motion","sound","review","human"] as const;
export type Role = typeof roles[number];
export const roleTitle: Record<Role,string> = {
  idea:"想象",director:"导演 AI",art:"美术 AI",motion:"动效 AI",sound:"声音 AI",review:"审查 AI",human:"我",
};
export const phase: Record<Role,number> = {idea:0,director:1,art:2,motion:2,sound:2,review:3,human:4};
export const phases = ["自由构思","导演编排","并行制作","审查","确认"];
export const nodeId=z.string().regex(/^[a-z][a-z0-9-]{0,45}$/);
export const outcomeText=z.string().trim().min(1).max(8000);
export const versionKey=z.string().regex(/^[0-9a-f]{64}$/);
export const nodeSettings=z.strictObject({
  model:modelProfile.optional(),adaptive:z.boolean().optional(),
  title:z.string().trim().min(1).max(60),
  instruction:z.string().trim().max(1600),
  inputs:z.array(nodeId).max(24),
  include_goal:z.boolean(), include_references:z.boolean(), include_intent:z.boolean(),
});
const task=nodeSettings.extend({
  id:nodeId,role:z.enum(roles),
  previous:z.strictObject({signature:versionKey,text:outcomeText,note:z.string().max(600),revision:z.number().int().positive()}).optional(),
  result:z.strictObject({model:modelProfile.optional(),text:outcomeText,at:z.iso.datetime(),signature:versionKey}).optional(),
  request:z.strictObject({from:nodeId,note:z.string().trim().min(1).max(600),at:z.iso.datetime()}).optional(),
});
export type Task=z.infer<typeof task>;
export const boardSchema=z.strictObject({
  revision:z.number().int().nonnegative(),
  nodes:z.array(task).min(1).max(24),
}).superRefine(({nodes},ctx)=>{
  const fail=(message:string)=>ctx.addIssue({code:"custom",message});
  if(new Set(nodes.map(n=>n.id)).size!==nodes.length) fail("节点编号重复");
  for(const n of nodes){
    if(new Set(n.inputs).size!==n.inputs.length) fail("重复连线");
    for(const id of n.inputs){
      const source=nodes.find(s=>s.id===id);
      if(!source || phase[source.role]>=phase[n.role]) fail("只能接收前面阶段的成果");
    }
    if(n.request && !nodes.some(s=>s.id===n.request?.from && s.role==="review" && s.inputs.includes(n.id)))
      fail("修改请求必须来自读取该成果的审查节点");
  }
});
export type Board=z.infer<typeof boardSchema>;
export function newTask(id:string,role:Role,title:string,inputs:string[]=[]):Task{
  return {id,role,title,inputs,instruction:"",include_goal:true,include_references:false,include_intent:false};
}
export const layouts=["studio","effect","audio","art","motion","chapters"] as const;
export type Layout=typeof layouts[number];
export const layoutTitles:Record<Layout,string>={
  studio:"完整创作",effect:"短特效",audio:"只做声音",art:"只做画面",motion:"只做动作",chapters:"分章制作",
};
export function suggestLayout(goal:string):Layout{
  const g=goal.trim();
  if(/^(?:仅|只)(?:需|要)?(?:改|做|换|调整|修改|替换|制作)?(?:声音|配音|音效|音乐|音频)/.test(g))return "audio";
  if(/^(?:只|仅)(?:改|做|修改|调整)(?:颜色|画面|材质|配色|光照)/.test(g))return "art";
  if(/^(?:只|仅)(?:改|做|修改|调整)(?:动作|动效|运动)/.test(g))return "motion";
  if(/(?:^|[^.\d])[1-9]\s*(?:秒|s\b)/i.test(g)&&/特效|动效/.test(g)&&!/音效|声音|音乐|旁白|配音/.test(g))return "effect";
  return "studio";
}
export function emptyPlan(layout:Layout="studio",chapters:string[]=[]):Board{
  const full=layout==="studio"||layout==="chapters";
  const direction=full||layout==="effect";
  const ideas=full?["idea-a","idea-b"]:direction?["idea-a"]:[];
  const nodes=ideas.map((id,i)=>({...newTask(id,"idea","独立构思 "+(i?"B":"A")),include_references:i===1}));
  if(direction)nodes.push(newTask("direction","director","创作意图",ideas));
  const inputs=direction?["direction"]:[];
  const production:Task[]=[];
  if(layout==="chapters"){
    chapters.forEach((title,i)=>production.push(newTask("chapter-"+(i+1),"motion",title,[...inputs])));
  }else{
    if(full||layout==="art")production.push(newTask("art","art","美术与材质",[...inputs]));
    if(full||layout==="effect"||layout==="motion")production.push(newTask("motion","motion","动作与特效",[...inputs]));
    if(full||layout==="audio")production.push(newTask("sound","sound","声音设计",[...inputs]));
  }
  return {revision:0,nodes:[...nodes,...production,newTask("review","review","审查与查漏",production.map(t=>t.id)),newTask("accept","human","确认",["review"])]};
}
// Only work connected to a confirmation is in the delivery queue. Detached
// experiments remain editable, including legacy idea-c and custom branches.
export function connectedNodes(board:Board,roots=board.nodes.filter(n=>n.role==="human")){
  const seen=new Set<string>();
  const visit=(node:Task)=>{
    if(seen.has(node.id))return;
    seen.add(node.id);
    for(const id of node.inputs)visit(board.nodes.find(n=>n.id===id)!);
  };
  roots.forEach(visit);
  return seen;
}
export const nodePointer=z.strictObject({project_id:z.number().int().positive(),node_id:nodeId});
const edit=z.strictObject({expected_revision:z.number().int().nonnegative()});
export const change=z.discriminatedUnion("kind",[
  edit.extend({kind:z.literal("plan"),layout:z.enum(layouts),chapters:z.array(nodeSettings.shape.title).min(2).max(19).optional()}),
  edit.extend({kind:z.literal("add"),role:z.enum(roles),title:nodeSettings.shape.title}),
  edit.extend({kind:z.literal("remove"),node_id:nodeId}),
  edit.extend({kind:z.literal("configure"),node_id:nodeId,settings:nodeSettings}),
  edit.extend({kind:z.literal("discount"),node_id:nodeId,detector:detectorId,outcome:z.enum(["covered","irrelevant"])}),
  edit.extend({kind:z.literal("forget"),node_id:nodeId,detector:detectorId,model:modelProfile}),
  edit.extend({kind:z.literal("assess"),node_id:nodeId,detector:detectorId,model:modelProfile,source_revision:z.number().int().positive(),outcome:verdict}),
  edit.extend({kind:z.literal("request"),detectors:z.array(detectorId).max(3).optional(),node_id:nodeId,target:nodeId,note:z.string().trim().min(1).max(600)}),
  z.strictObject({kind:z.literal("submit"),node_id:nodeId,token:versionKey,text:outcomeText}),
]);
export const handoff=z.strictObject({
  role:z.enum(roles),task:z.string(),instruction:z.string(),constraints:z.string(),
  goal:z.string().optional(),references:z.string().optional(),intent:z.string().optional(),
  creative_path:pathSummarySchema.optional(),
  explore:z.literal(true).optional(),
  review_checks:recommendations.optional(),
  feedback:z.string().optional(),prior:z.string().optional(),
  inputs:z.array(z.strictObject({id:nodeId,title:z.string(),text:outcomeText})),
});
export const workerPointer=nodePointer.extend({trial:trialSetup.optional()});
export const scopedContext=z.strictObject({context:handoff,trial_key:versionKey.optional(),trends:z.array(trend).optional(),candidates:recommendations.optional(),review_stats:z.array(metrics).optional(),token:versionKey,waiting:z.array(nodeId)});
export const boardView=z.strictObject({
  project_id:z.number(),name:z.string(),goal:z.string(),intent:z.string().optional(),intent_revision:z.number(),
  board:boardSchema,
  rechecks:z.array(recheck).optional(),
  learned:z.array(z.strictObject({node:nodeId,detector:detectorId,model:modelProfile,outcome:verdict})).optional(),
  states:z.array(z.strictObject({id:nodeId,status:z.enum(["pending","ready","waiting","done","stale","revision"])})),
});
export type BoardView=z.infer<typeof boardView>;
export type Handoff=z.infer<typeof handoff>;
