import {z} from "../../../../runtime/actions";
import type {sceneRenderContract} from "./render-relations";

const position=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const id=z.string().trim().min(1).max(120);
const kinds=z.enum(["bound_to","occludes","in_front"]);
export const rendererInventory=z.strictObject({
  digest:z.string().regex(/^[a-f0-9]{64}$/),
  supports:z.array(kinds).max(3),
  objects:z.array(z.strictObject({
    id,start_frame:position,end_frame:position,anchors:z.array(id).max(96),
  })).max(512),
});
const issue=z.strictObject({
  code:z.enum(["stale_graph","invalid_range","ambiguous_object","unsupported_relation","missing_object","missing_anchor"]),
  scene_id:z.string(),relation_id:z.string().optional(),object_id:z.string().optional(),anchor:z.string().optional(),
  start_frame:position.optional(),end_frame:position.optional(),
});
export const renderReadiness=z.strictObject({status:z.enum(["ready","blocked"]),issues:z.array(issue)});
type Issue=z.infer<typeof issue>;
type Span={start_frame:number;end_frame:number};

function firstGap(spans:Span[],start:number,end:number):Span|null {
  let next=start;
  for(const span of spans){
    if(span.end_frame<=next)continue;
    if(span.start_frame>next)return {start_frame:next,end_frame:Math.min(end,span.start_frame)};
    next=span.end_frame;
    if(next>=end)return null;
  }
  return {start_frame:next,end_frame:end};
}

export function checkRenderReadiness(contract:z.infer<typeof sceneRenderContract>, inventory:z.infer<typeof rendererInventory>):z.infer<typeof renderReadiness>{
  const issues:Issue[]=[];
  const add=(code:Issue["code"],rest:Omit<Issue,"scene_id"|"code">={})=>issues.push({code,scene_id:contract.scene_id,...rest});
  const done=()=>({status:issues.length?"blocked" as const:"ready" as const,issues});
  if(inventory.digest!==contract.digest){add("stale_graph");return done();}
  type Row=(typeof inventory.objects)[number];
  const objects=new Map<string,Row[]>();
  for(const row of inventory.objects){
    if(row.start_frame>=row.end_frame||row.end_frame>contract.frames){
      add("invalid_range",{object_id:row.id,start_frame:row.start_frame,end_frame:row.end_frame});
      continue;
    }
    if(!objects.has(row.id))objects.set(row.id,[]);
    objects.get(row.id)!.push(row);
  }
  for(const [id,rows] of objects){
    rows.sort((a,b)=>a.start_frame-b.start_frame||a.end_frame-b.end_frame);
    for(let i=1;i<rows.length;i++){
      const a=rows[i-1]!,b=rows[i]!;
      if(a.end_frame>b.start_frame){
        add("ambiguous_object",{object_id:id,start_frame:b.start_frame,end_frame:Math.min(a.end_frame,b.end_frame)});
        break;
      }
    }
  }
  if(issues.length)return done();
  const supports=new Set(inventory.supports);
  for(const rule of contract.relations){
    const {start_frame,end_frame}=rule.scope!;
    const relation_id=rule.id;
    if(rule.kind!=="bound_to"&&rule.kind!=="occludes"&&rule.kind!=="in_front")continue;
    if(!supports.has(rule.kind)){add("unsupported_relation",{relation_id,start_frame,end_frame});continue;}
    const anchor=rule.kind==="bound_to"?rule.anchors:undefined;
    function check(object_id:string,start:number,point?:string){
      const rows=objects.get(object_id)??[];
      const absent=firstGap(rows,start,end_frame);
      if(absent){add("missing_object",{relation_id,object_id,...absent});return;}
      if(point!==undefined){
        const gap=firstGap(rows.filter(x=>x.anchors.includes(point)),start_frame,end_frame);
        if(gap)add("missing_anchor",{relation_id,object_id,anchor:point,...gap});
      }
    }
    check(rule.from,anchor?.max_handoff_px!==undefined?Math.max(0,start_frame-1):start_frame,anchor?.child);
    check(rule.to,start_frame,anchor?.parent);
  }
  return done();
}
