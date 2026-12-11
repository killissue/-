export type SketchLayerRelation = {front: string; behind: string; note?: string};
type Layer = {id: string; locks: {order: boolean}};
export const layerPair = ({front,behind}:SketchLayerRelation) => [front,behind].sort().join(":");

/** Exclude descriptions made stale by a deliberate manual reorder or deletion. */
export function retainedLayerRelations(shapes:readonly Layer[], relations:readonly SketchLayerRelation[]) {
  const index=new Map(shapes.map((shape,i)=>[shape.id,i]));
  return relations.filter(({front,behind})=>(index.get(front)??-1)>(index.get(behind)??Infinity));
}

/** Painter's order: back to front. Unrelated nodes keep authored order where constraints permit. */
export function orderSketchLayers<T extends Layer>(
  shapes:readonly T[], relations:readonly SketchLayerRelation[], previous:readonly Layer[],
):T[] {
  const ids=new Set(shapes.map(shape=>shape.id));
  const after=new Map(shapes.map(shape=>[shape.id,new Set<string>()]));
  const incoming=new Map(shapes.map(shape=>[shape.id,0]));
  const edge=(back:string,front:string)=>{
    if(back===front||!ids.has(back)||!ids.has(front))throw Error("图层关系必须指向当前帧的两个不同元素");
    if(after.get(back)!.has(front))return;
    after.get(back)!.add(front);
    incoming.set(front,incoming.get(front)!+1);
  };
  for(const {behind,front} of relations)edge(behind,front);
  for (const [i,back] of previous.entries())for (const front of previous.slice(i+1))
    if (back.locks.order||front.locks.order)edge(back.id,front.id);
  const result:T[]=[];
  while(result.length<shapes.length){
    const ready=shapes.find(shape=>incoming.get(shape.id)===0);
    if(!ready)throw Error("图层关系相互冲突，或违反了已锁定的叠放顺序");
    incoming.set(ready.id,-1);
    result.push(ready);
    for(const child of after.get(ready.id)!)incoming.set(child,incoming.get(child)!-1);
  }
  return result;
}
