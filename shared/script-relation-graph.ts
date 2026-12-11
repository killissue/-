import {z} from "zod";

const key=z.string().regex(/^[a-z0-9_-]{1,80}$/i);
const graphNodes=z.array(z.strictObject({id:key,label:z.string().trim().min(1).max(80),kind:z.enum(["object","beat"])})).min(2).max(36);
const graphEdges=z.array(z.strictObject({
    id:key,from:key,to:key,kind:z.enum(["in_front","occludes","before","looks_at","part_of"]),
    note:z.string().trim().min(1).max(160).optional(),
  })).min(1).max(48);
const graphBase=z.strictObject({script_version:z.number().int().positive(),nodes:graphNodes,edges:graphEdges});
const validGraph=(graph:z.infer<typeof graphBase>)=>{
  const nodes=new Map(graph.nodes.map(item=>[item.id,item.kind]));
  return nodes.size===graph.nodes.length && new Set(graph.edges.map(item=>item.id)).size===graph.edges.length &&
    graph.edges.every(edge=>edge.from!==edge.to&&nodes.has(edge.from)&&nodes.has(edge.to)&&
      (edge.kind==="before"?nodes.get(edge.from)==="beat"&&nodes.get(edge.to)==="beat":
        nodes.get(edge.from)==="object"&&nodes.get(edge.to)==="object"));
};
const error="文稿关系图的对象、节拍或连线无效";
export const scriptRelationGraphInput=graphBase.refine(validGraph,error);

export const scriptRelationGraphSchema=graphBase.extend({graph_revision:z.number().int().positive()}).refine(validGraph,error);
export const sourceSketchRelationSchema=z.strictObject({ graph_revision:z.number().int().positive(),edge_id:key });

export const scriptGraphModelSchema=z.strictObject({
  nodes:graphNodes,
  edges:z.array(z.strictObject({
    ...graphEdges.element.shape,
    note:z.string().trim().min(1).max(160).nullable(),
  })).min(1).max(48),
});
export type ScriptRelationGraph=z.infer<typeof scriptRelationGraphSchema>;
export type ScriptRelationGraphInput=z.infer<typeof scriptRelationGraphInput>;
