import {z} from "zod";

const label=z.string().trim().min(1);
const unit=z.number().min(0).max(1);
const visibility=z.enum(["visible","occluded","out_of_frame","unknown"]);
const sampleCount=z.number().int().nonnegative();
const entity=z.object({
  id:label,kind:z.enum(["actor","object","group"]),count:z.number().int().nonnegative().optional(),state:label.optional(),
  position:z.tuple([unit,unit]).optional(),velocity:z.tuple([z.number(),z.number()]).optional(),
  exit:z.boolean().optional(),intent:label.optional(),
  visibility:visibility.optional(),
  visibility_basis:z.enum(["exact_mesh_ray","actor_mesh_samples","anchor_frustum","no_subject_surface","coincident_depth","unverified_model"]).optional(),
  occluder:label.optional(),depth_m:z.number().nonnegative().optional(),occluder_depth_m:z.number().nonnegative().optional(),
  mesh_samples:z.object({visible:sampleCount,occluded:sampleCount,out_of_frame:sampleCount,unknown:sampleCount}).strict().optional()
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
const observed=(item:Item)=>item.visibility===undefined||item.visibility==="visible";

export function visualMemory(data:unknown,run:number,fps:number,scenes:Scene[],focus:string){
  const plan=memory.parse(data);
  if(plan.run!==run||plan.fps!==fps)throw Error("执行单或帧率不符");
  const target=scenes.find(s=>s.scene===focus);
  if(!target)throw Error("场景不存在");
  const tracks=new Map<string,Track>();
  const visibleTracks=new Map<string,Track>();
  const comparisons=[];
  let previous=-1;
  let lastSeen:Track[]=[];
  let lastVisible:Track[]=[];
  for(const sample of plan.samples){
    const {frame,view,scene}=sample;
    if(previous<target.end&&frame>=target.end){
      lastSeen=[...tracks.values()];lastVisible=[...visibleTracks.values()];
    }
    if(frame<=previous)throw Error("采样帧应严格递增");
    previous=frame;
    if(!scenes.some(s=>s.scene===scene&&frame>=s.start&&frame<s.end))throw Error("采样帧不属于指定场景");
    for(const item of sample.entities){
      const prior=tracks.get(item.id);
      if(prior&&prior.item.kind!==item.kind)throw Error("同一标识的对象类型发生变化");
      if(prior&&(scene===focus||prior.scene===focus)){
        comparisons.push(compare(prior,sample,item,plan.tolerance));
      }
      if(item.exit){tracks.delete(item.id);visibleTracks.delete(item.id);}
      else {
        const track={frame,scene,view,item};tracks.set(item.id,track);
        if(observed(item))visibleTracks.set(item.id,track);
      }
    }
  }
  return {run,scene:focus,fps,tolerance:plan.tolerance,comparisons,
    lastSeen:previous<target.end?[...tracks.values()]:lastSeen,
    lastVisible:previous<target.end?[...visibleTracks.values()]:lastVisible,
    visibilityEvents:comparisons.flatMap(c=>c.visibilityEvent?[{id:c.id,frame:c.to.frame,scene:c.to.scene,view:c.to.view,...c.visibilityEvent}]:[]),
    guide:"按输入标识核对相邻帧。仅比较双方都可见的运动；遮挡、出画和不明是独立观测事件，不自动判错。不跨空帧或遮挡推测运动；未登记不代表消失。换机位仅记录新证据，不推断物理遮挡原因。旧轨迹没有可见性字段时保留原有比较行为。提示不阻断创作。"};
}

function compare(prior:Track,sample:Sample,item:Item,tolerance:number){
  const a=prior.item,b=item;
  const consecutive=sample.frame===prior.frame+1;
  const sameView=sample.view===prior.view;
  const changes:string[]=[];
  const comparable=observed(a)&&observed(b);
  if(consecutive&&sameView&&comparable&&a.count!==undefined&&b.count!==undefined&&a.count!==b.count)changes.push("可见数量变化");
  if(consecutive&&comparable&&a.state&&b.state&&a.state!==b.state)changes.push("状态变化");
  if(consecutive&&sameView&&comparable){
    if(a.position&&b.position){
      const dx=b.position[0]-a.position[0]-(a.velocity?.[0]??0);
      const dy=b.position[1]-a.position[1]-(a.velocity?.[1]??0);
      if(Math.hypot(dx,dy)>tolerance)changes.push("位置跳变");
    }
    if(a.velocity&&b.velocity&&a.velocity[0]*b.velocity[0]+a.velocity[1]*b.velocity[1]<0)
      changes.push("运动反向");
  }
  return {id:item.id,from:prior,to:{frame:sample.frame,scene:sample.scene,view:sample.view,item},
    consecutive,sameView,changes,review:item.intent?[]:changes,intent:item.intent,
    visibilityEvent:consecutive?visibilityChange(a,b,sameView):undefined};
}

// Visibility transitions are observations, not creative errors. Camera cuts
// and unknown-model intervals cannot certify a physical occlusion transition.
function visibilityChange(a:Item,b:Item,sameView:boolean){
 const from=a.visibility,to=b.visibility;
 if(!from||!to)return;
 const changed=from!==to;
 if(!changed&&!(from==="occluded"&&a.occluder&&b.occluder&&a.occluder!==b.occluder))return;
 let kind:string,label:string;
 if(!sameView){kind="camera_change";label="换机位：仅记录可见性差异";}
 else if(to==="unknown"){kind="unknown_enter";label="进入不可验证状态";}
 else if(from==="unknown"){kind="unknown_clear";label="恢复可验证状态";}
 else if(to==="out_of_frame"){kind="frame_exit";label="出画";}
 else if(from==="out_of_frame"){kind="frame_enter";label="入画";}
 else if(to==="occluded"&&from==="visible"){kind="occlusion_enter";label="进入遮挡";}
 else if(from==="occluded"&&to==="visible"){kind="occlusion_exit";label="遮挡解除";}
 else {kind="occluder_change";label="遮挡物改变";}
 return {kind,label,from,to,...(b.occluder?{occluder:b.occluder}:{}),...(a.occluder?{prior_occluder:a.occluder}:{}),...(b.visibility_basis?{basis:b.visibility_basis}:{})};
}
