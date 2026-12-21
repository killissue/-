import {creativePathRelationLabels,creativePathStampLabels,type CreativePathBoardData,type CreativePathRole,creativePathOutputsSchema} from "./creative-path-brief";
import {z} from "zod";

const branchFor=(kind:keyof typeof creativePathStampLabels):CreativePathRole=>kind==="reverse"?"reverse":"creative";
const byId=<T extends {id:string}>(a:T,b:T)=>a.id.localeCompare(b.id,"en");
const assets=z.strictObject({id:z.string(),name:z.string(),mime:z.string(),size:z.number(),locator:z.string().optional(),url:z.string(),available:z.boolean()});
const node=z.strictObject({id:z.string(),title:z.string(),excerpt:z.string().optional(),asset:assets.optional(),card_ids:z.array(z.string()).optional(),
  uses:z.array(z.strictObject({kind:z.enum(["script","reverse","studio","music"]),label:z.string(),instruction:z.string()})),
});
export const creativePathWorkOrderSchema=z.strictObject({
  role:z.enum(["creative","reverse"]),
  notes:z.array(node),
  tasks:z.array(node.extend({state:z.enum(["ready","waiting"]),missing_assets:z.array(z.string()),wait_for:z.array(z.strictObject({
    source:z.string(),source_title:z.string(),source_roles:z.array(z.enum(["creative","reverse"])),
    output:z.string(),asset:assets.nullable(),
  }))})),
  relations:z.array(z.strictObject({
    from:z.string(),to:z.string(),kind:z.enum(["supports","merges","borrows","requires"]),label:z.string(),note:z.string(),
  })),
});
type Outputs=z.infer<typeof creativePathOutputsSchema>;
export function compileCreativePathWorkOrder(board:CreativePathBoardData, role:CreativePathRole, outputs:Outputs=[],available=new Set<string>()):z.infer<typeof creativePathWorkOrderSchema>{
  const makeAsset=(asset:Outputs[number]["asset"])=>({...asset,available:available.has(asset.id),url:"/api/creative-path-assets/"+asset.id});
  type Target=z.infer<typeof node>;
  const records=new Map<string,Target>();
  for(const card of [...board.cards].sort(byId))records.set(card.id,{
    id:card.id,title:card.title,excerpt:card.body,
    ...(card.asset?{asset:makeAsset(card.asset)}:{}),
    uses:(card.stamps??[]).map(stamp=>({kind:stamp.kind,label:creativePathStampLabels[stamp.kind],instruction:stamp.note})),
  });
  for(const bundle of [...board.bundles??[]].sort(byId))records.set(bundle.id,{
    id:bundle.id,title:bundle.title,card_ids:[...bundle.cardIds].sort(),
    uses:(bundle.stamps??[]).map(stamp=>({kind:stamp.kind,label:creativePathStampLabels[stamp.kind],instruction:stamp.note})),
  });
  const isTyped=(edge:CreativePathBoardData["links"][number])=>edge.kind&&edge.kind!=="related";
  const explicit=[...board.links].filter(isTyped).sort((a,b)=>a.a.localeCompare(b.a,"en")||a.b.localeCompare(b.b,"en"));
  const planned=(id:string)=>explicit.some(edge=>
    (edge.kind==="requires"&&(edge.a===id||edge.b===id))||(edge.kind==="merges"&&edge.b===id));
  const globalNotes=new Set(role==="creative"?["question","script"]:[]);
  const ownUse=(n:Target)=>n.uses.some(use=>branchFor(use.kind)===role);
  const targets=[...records.values()].filter(n=>ownUse(n)||(!n.uses.length&&role==="creative"&&planned(n.id)));
  const picked=new Set([...targets.map(n=>n.id),...globalNotes]);
  // Follow evidence/dependency inputs backwards. A reverse source is readable but is not a creative task.
  const contextFor=new Set(picked);
  // A stamped member can use the inputs and prerequisites of its physical stack.
  const stackOf=new Map((board.bundles??[]).flatMap(b=>b.cardIds.map(id=>[id,b.id] as const)));
  for(const id of picked){const stack=stackOf.get(id);if(stack)contextFor.add(stack);}
  for(let changed=true;changed;){
    changed=false;
    for(const edge of explicit)if(contextFor.has(edge.b)&&!contextFor.has(edge.a)){contextFor.add(edge.a);changed=true;}
  }
  for(const id of [...contextFor])for(const card of records.get(id)?.card_ids??[])contextFor.add(card);
  const relations=explicit.filter(edge=>contextFor.has(edge.a)&&contextFor.has(edge.b)).map(edge=>{
    const kind=edge.kind as "supports"|"merges"|"borrows"|"requires";
    return {from:edge.a,to:edge.b,kind,label:creativePathRelationLabels[kind],note:edge.note??""};
  });
  const tasks=targets.map(n=>{
    const targetIds=new Set([n.id,...(stackOf.has(n.id)?[stackOf.get(n.id)!]:[])]);
    const directInputs=relations.filter(edge=>edge.kind!=="requires"&&targetIds.has(edge.to)).map(edge=>edge.from);
    const needed=new Set([n.id,...directInputs]);
    for(const id of [...needed])for(const card of records.get(id)?.card_ids??[])needed.add(card);
    const missing_assets=[...needed].map(id=>records.get(id)?.asset).filter(asset=>asset&&!asset.available).map(asset=>asset!.id);
    const wait_for=relations.filter(edge=>edge.kind==="requires"&&targetIds.has(edge.to)&&edge.from!==n.id).map(edge=>{
      const source=records.get(edge.from)!;
      const receipt=outputs.find(o=>o.source===source.id&&o.output===edge.note.trim()&&available.has(o.asset.id));
      return {source:source.id,source_title:source.title,source_roles:source.uses.length?[...new Set(source.uses.map(use=>branchFor(use.kind)))]:["creative" as const],
        output:edge.note.trim(),asset:receipt?makeAsset(receipt.asset):null};
    });
    return {...n,uses:n.uses.filter(use=>branchFor(use.kind)===role),state:missing_assets.length||wait_for.some(input=>!input.asset)?"waiting" as const:"ready" as const,missing_assets:[...new Set(missing_assets)],wait_for};
  });
  const taskIds=new Set(tasks.map(t=>t.id));
  // DU-006: include free text only after resolving the graph. A note must not
  // pull in dependencies, promote a task, or bypass a stamp on its stack.
  const notes=[...records.values()].filter(n=>{
    if(taskIds.has(n.id))return false;
    if(contextFor.has(n.id))return true;
    if(n.uses.length||!n.excerpt?.trim())return false;
    const stack=stackOf.get(n.id);
    return !stack||!records.get(stack)?.uses.length;
  });
  return {role,tasks,relations,notes};
}

// Keep the full order in the task pack. Small handoffs carry dependency names,
// not source text, private reverse notes or an implicit instruction to execute.
export const pathSummarySchema=z.strictObject({
  brief_revision:z.string(),role:z.enum(["creative","reverse"]),
  tasks:z.array(z.strictObject({
    id:z.string(),title:z.string(),uses:z.array(z.string()),state:z.enum(["ready","waiting"]),
    waiting_for:z.array(z.string()),missing_assets:z.array(z.string()),
  })),
  instruction:z.string(),
});
export function pathNoteCount(order:z.infer<typeof creativePathWorkOrderSchema>){
  return order.notes.filter(n=>n.excerpt?.trim()).length;
}
export function pathSummary(order:z.infer<typeof creativePathWorkOrderSchema>,revision:string){
  const count=pathNoteCount(order);
  const cue=count?`有 ${count} 条文字备注，开工前用 getCreativePathWorkOrder 核对 work_order.notes 和原件。`:"开工前用 getCreativePathWorkOrder 核对当前原件。";
  return {brief_revision:revision,role:order.role,tasks:order.tasks.map(t=>({
    id:t.id,title:t.title,uses:t.uses.map(u=>u.kind),state:t.state,
    waiting_for:t.wait_for.filter(w=>!w.asset).map(w=>w.output),missing_assets:t.missing_assets,
  })),instruction:"按用途和依赖分别处理。ready 表示具备输入，不代表已完成；waiting 只影响相连任务。构思不代替制作、批次证据或验收。执行单显示建单时状态。"+cue};
}
export function frozenPath(pack:Record<string,unknown>|null|undefined){
  const path=pathSummarySchema.safeParse(pack?.creative_path_snapshot).data;
  return path?{creative_path_snapshot:path}:{};
}
