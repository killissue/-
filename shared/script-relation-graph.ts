import {z} from "zod";

const key=z.string().regex(/^[a-z0-9_-]{1,80}$/i);
const frame=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const scope=z.strictObject({scene_id:key,start_frame:frame,end_frame:frame})
  .refine(s=>s.start_frame<s.end_frame,"镜头区间必须是非空的 [起帧,结束帧)");
const anchors=z.strictObject({child:key,parent:key,max_error_px:z.number().finite().min(0).max(8).default(2),
  max_handoff_px:z.number().finite().min(0).max(32).optional()});
const graphNodes=z.array(z.strictObject({id:key,label:z.string().trim().min(1).max(80),kind:z.enum(["object","beat"])})).min(2).max(36);
const semanticEdgeSchema=z.strictObject({
    id:key,from:key,to:key,kind:z.enum(["in_front","occludes","before","looks_at","part_of","bound_to"]),
    note:z.string().trim().min(1).max(160).optional(),
  });
export const graphEdgeSchema=semanticEdgeSchema.extend({scope:scope.optional(),anchors:anchors.optional()});
const graphEdges=z.array(graphEdgeSchema).min(1).max(96);
const graphBase=z.strictObject({script_version:z.number().int().positive(),nodes:graphNodes,edges:graphEdges});
type Edge=z.infer<typeof graphEdgeSchema>;
const depth=(e:Edge)=>e.kind==="occludes"||e.kind==="in_front";
function cyclic(edges:Edge[]) {
  const seen=new Set<string>(), active=new Set<string>();
  function visit(id:string):boolean {
    if(active.has(id))return true;
    if(seen.has(id))return false;
    active.add(id);
    if(edges.some(e=>e.from===id&&visit(e.to)))return true;
    active.delete(id);seen.add(id);return false;
  }
  return edges.some(e=>visit(e.from));
}
function validGraph(graph:z.infer<typeof graphBase>,ctx:z.RefinementCtx) {
  const err=(message:string)=>ctx.addIssue({code:"custom",message});
  const nodes=new Map(graph.nodes.map(n=>[n.id,n.kind]));
  if(nodes.size!==graph.nodes.length||new Set(graph.edges.map(e=>e.id)).size!==graph.edges.length)err("图谱 ID 重复");
  for(const e of graph.edges){
    const k=e.kind==="before"?"beat":"object";
    if(e.from===e.to||nodes.get(e.from)!==k||nodes.get(e.to)!==k)err("关系端点无效："+e.id);
    if(e.scope&&!depth(e)&&e.kind!=="bound_to")err("该关系不能编入镜头："+e.id);
    if(e.anchors&&(!e.scope||e.kind!=="bound_to"))err("锚点只用于定位到镜头的绑定："+e.id);
    if(e.scope&&e.kind==="bound_to"&&!e.anchors)err("镜头绑定缺少双方锚点："+e.id);
    if(e.scope&&e.anchors?.max_handoff_px!==undefined&&!graph.edges.some(p=>p.kind==="bound_to"&&p.from===e.from&&
      p.scope?.scene_id===e.scope!.scene_id&&p.scope.end_frame===e.scope!.start_frame))err("交接缺少相邻的来源绑定："+e.id);
  }
  const parts=graph.edges.filter(e=>e.kind==="part_of");
  if(cyclic(parts)||new Set(parts.map(e=>e.from)).size!==parts.length)err("部件归属成环或有多个父级");
  const scoped=graph.edges.filter(e=>e.scope);
  for(const e of scoped){
    const s=e.scope!;
    const active=scoped.filter(x=>x.scope!.scene_id===s.scene_id&&x.scope!.start_frame<=s.start_frame&&s.start_frame<x.scope!.end_frame);
    const binding=active.filter(x=>x.kind==="bound_to");
    if(cyclic(active.filter(depth))||cyclic(binding)||new Set(binding.map(x=>x.from)).size!==binding.length)
      err("镜头 "+s.scene_id+" 的关系成环或绑定双重归属");
  }
}
export const scriptRelationGraphInput=graphBase.superRefine(validGraph);
export const scriptRelationGraphSchema=graphBase.extend({graph_revision:z.number().int().positive()}).superRefine(validGraph);
export const sourceSketchRelationSchema=z.strictObject({ graph_revision:z.number().int().positive(),edge_id:key });

export const scriptGraphModelSchema=z.strictObject({
  nodes:graphNodes,
  edges:z.array(z.strictObject({
    ...semanticEdgeSchema.shape,
    note:z.string().trim().min(1).max(160).nullable(),
  })).min(1).max(48),
});
export type ScriptRelationGraph=z.infer<typeof scriptRelationGraphSchema>;
export type ScriptRelationGraphInput=z.infer<typeof scriptRelationGraphInput>;
