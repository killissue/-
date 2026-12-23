import { z } from "zod";

// Engine-neutral: these are named channels of a reusable editable asset, not
// a mandate to use a particular rig, renderer, or interpolation.
const key=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const note=z.string().trim().min(1).max(300);
const frame=z.number().int().nonnegative().max(36000);
const sha=z.string().regex(/^[0-9a-f]{64}$/);
const value=z.union([z.number().finite(),z.boolean(),z.string().max(120),
  z.tuple([z.number().finite(),z.number().finite(),z.number().finite()])]);
export const performanceState=z.record(key,value).refine(x=>Object.keys(x).length>0&&Object.keys(x).length<=24,"表演状态须有1–24个通道");
const fileRef=z.string().regex(/^deliverables\/(?:[^/\\?#:%]+\/)*[^/\\?#:%]+\.(json|svg|glb|blend|zip)$/i)
  .refine(s=>!s.split("/").some(p=>p==="."||p===".."),"资产必须在交付目录中");
const assetInput=z.strictObject({id:key,name:note,kind:z.enum(["character","prop","set"]),source_ref:fileRef,
  description:note,default_state:performanceState});
const asset=assetInput.extend({snapshot_ref:fileRef,sha256:sha,bytes:z.number().int().positive().max(64*1024*1024)});
const entry=z.discriminatedUnion("mode",[
  z.strictObject({mode:z.literal("inherit")}),
  z.strictObject({mode:z.literal("explicit"),state:performanceState,reason:note}),
]);
const take=z.strictObject({asset_id:key,entry,keys:z.array(z.strictObject({frame:frame.positive(),state:performanceState,cue:note.optional()})).max(64)})
  .refine(t=>t.keys.every((k,i)=>i===0||k.frame>t.keys[i-1]!.frame),"动作关键点必须递增");
const shot=z.strictObject({scene_id:key,actors:z.array(take).min(1).max(16)})
  .refine(s=>new Set(s.actors.map(t=>t.asset_id)).size===s.actors.length,"同镜头的资产不能重复");
const planBase=z.strictObject({script_version:z.number().int().positive(),assets:z.array(assetInput).min(1).max(48),shots:z.array(shot).min(1).max(200)});
function validPlan(p:z.infer<typeof planBase>,ctx:z.RefinementCtx) {
  const ids=new Set(p.assets.map(a=>a.id));
  if(ids.size!==p.assets.length||new Set(p.shots.map(s=>s.scene_id)).size!==p.shots.length)
    ctx.addIssue({code:"custom",message:"资产或镜头 ID 重复"});
  for(const s of p.shots)for(const t of s.actors){
    const a=p.assets.find(x=>x.id===t.asset_id);
    if(!a){ctx.addIssue({code:"custom",message:"未登记资产："+t.asset_id});continue;}
    const base=a.default_state, channels=Object.keys(base).sort().join(",");
    const shape=(v:unknown)=>Array.isArray(v)?"vec3":typeof v;
    for(const state of [...(t.entry.mode==="explicit"?[t.entry.state]:[]),...t.keys.map(k=>k.state)])
      if(Object.keys(state).sort().join(",")!==channels||Object.keys(base).some(k=>shape(state[k])!==shape(base[k])))
        ctx.addIssue({code:"custom",message:"状态通道与资产定义不一致："+s.scene_id+"/"+a.id});
  }
}
export const performancePlanInput=planBase.superRefine(validPlan);
export const performancePlanSchema=planBase.extend({assets:z.array(asset).min(1).max(48),revision:z.number().int().positive()}).superRefine(validPlan);
export type PerformancePlan=z.infer<typeof performancePlanSchema>;
export type PerformancePlanInput=z.infer<typeof performancePlanInput>;
export const performanceSceneSchema=z.strictObject({revision:z.number().int().positive(),script_version:z.number().int().positive(),
  scene_id:key,frames:frame.positive(),fps:z.number().positive(),actors:z.array(z.strictObject({
    asset,entry:entry,initial:performanceState,keys:take.shape.keys,final:performanceState,
    inherited_from:key.optional(),
  })).min(1).max(16)});
/** Resolve in actual editorial order, not submission order. Explicit starts
 * allow deliberate cuts/time jumps; inheritance is exact, never guessed. */
export function freezePerformancePlan(plan:PerformancePlan,version:unknown,fps:unknown,scenes:unknown[]){
  if(plan.script_version!==version)throw Error("表演计划文稿版本已变化，请重新确认");
  const ordered=scenes as {id:string,dur:number}[];
  const missing=plan.shots.find(s=>!ordered.some(o=>o.id===s.scene_id));
  if(missing)throw Error("表演计划引用不存在的镜头："+missing.scene_id);
  const last=new Map<string,{scene_id:string,state:z.infer<typeof performanceState>}>();
  const output:Record<string,z.infer<typeof performanceSceneSchema>>=Object.create(null);
  for(const s of ordered){
    const planned=plan.shots.find(p=>p.scene_id===s.id);if(!planned)continue;
    const actors=planned.actors.map(t=>{
      const a=plan.assets.find(x=>x.id===t.asset_id)!;
      const prior=last.get(a.id);
      if(t.keys.some(k=>k.frame>=s.dur))throw Error("动作帧超出镜头："+s.id+"/"+a.id);
      if(t.entry.mode==="inherit"&&!prior)throw Error("没有可继承的上一镜头状态："+s.id+"/"+a.id);
      const initial=t.entry.mode==="explicit"?t.entry.state:prior!.state;
      const final=t.keys.at(-1)?.state??initial;
      last.set(a.id,{scene_id:s.id,state:final});
      return {asset:a,entry:t.entry,initial,keys:t.keys,final,...(t.entry.mode==="inherit"?{inherited_from:prior!.scene_id}:{})};
    });
    output[s.id]=performanceSceneSchema.parse({revision:plan.revision,script_version:plan.script_version,scene_id:s.id,frames:s.dur,fps,actors});
  }
  return output;
}
