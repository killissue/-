import {z} from "zod";

const label=z.string().trim().min(1);
const unit=z.number().min(0).max(1);
const entity=z.object({
  id:label,kind:z.enum(["actor","object","group"]),count:z.number().int().nonnegative().optional(),state:label.optional(),
  position:z.tuple([unit,unit]).optional(),velocity:z.tuple([z.number(),z.number()]).optional(),
  exit:z.boolean().optional(),intent:label.optional()
}).strict();
const memory=z.object({
  run:z.number().int().positive(),fps:z.number().positive(),
  tolerance:unit.default(.035),
  samples:z.array(z.object({
    scene:label,frame:z.number().int().nonnegative(),view:label,
    entities:z.array(entity).refine(items=>new Set(items.map(x=>x.id)).size===items.length,"同帧标识重复")
  }).strict()).min(1)
}).strict();

type Sample=z.infer<typeof memory>["samples"][number];
type Item=z.infer<typeof entity>;
type Track={frame:number;scene:string;view:string;item:Item};
type Scene={scene:string;start:number;end:number};

export function visualMemory(data:unknown,run:number,fps:number,scenes:Scene[],focus:string){
  const plan=memory.parse(data);
  if(plan.run!==run||plan.fps!==fps)throw Error("执行单或帧率不符");
  const target=scenes.find(s=>s.scene===focus);
  if(!target)throw Error("场景不存在");
  const tracks=new Map<string,Track>();
  const comparisons=[];
  let previous=-1;
  let lastSeen:Track[]=[];
  for(const sample of plan.samples){
    const {frame,view,scene}=sample;
    if(previous<target.end&&frame>=target.end)lastSeen=[...tracks.values()];
    if(frame<=previous)throw Error("采样帧应严格递增");
    previous=frame;
    if(!scenes.some(s=>s.scene===scene&&frame>=s.start&&frame<s.end))throw Error("采样帧不属于指定场景");
    for(const item of sample.entities){
      const prior=tracks.get(item.id);
      if(prior&&prior.item.kind!==item.kind)throw Error("同一标识的对象类型发生变化");
      if(prior&&(scene===focus||prior.scene===focus)){
        comparisons.push(compare(prior,sample,item,plan.tolerance));
      }
      if(item.exit)tracks.delete(item.id);
      else tracks.set(item.id,{frame,scene,view,item});
    }
  }
  return {run,scene:focus,fps,tolerance:plan.tolerance,comparisons,
    lastSeen:previous<target.end?[...tracks.values()]:lastSeen,guide:"按输入标识核对相邻帧。跨帧间隔只保留上次观测，不推测中间运动。未登记不代表消失。换机位跳过屏幕运动比较。提示不阻断创作。"};
}

function compare(prior:Track,sample:Sample,item:Item,tolerance:number){
  const a=prior.item,b=item;
  const consecutive=sample.frame===prior.frame+1;
  const sameView=sample.view===prior.view;
  const changes:string[]=[];
  if(consecutive&&sameView&&a.count!==undefined&&b.count!==undefined&&a.count!==b.count)changes.push("可见数量变化");
  if(consecutive&&a.state&&b.state&&a.state!==b.state)changes.push("状态变化");
  if(consecutive&&sameView){
    if(a.position&&b.position){
      const dx=b.position[0]-a.position[0]-(a.velocity?.[0]??0);
      const dy=b.position[1]-a.position[1]-(a.velocity?.[1]??0);
      if(Math.hypot(dx,dy)>tolerance)changes.push("位置跳变");
    }
    if(a.velocity&&b.velocity&&a.velocity[0]*b.velocity[0]+a.velocity[1]*b.velocity[1]<0)
      changes.push("运动反向");
  }
  return {id:item.id,from:prior,to:{frame:sample.frame,scene:sample.scene,view:sample.view,item},
    consecutive,sameView,changes,review:item.intent?[]:changes,intent:item.intent};
}
