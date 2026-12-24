import {z} from "zod";
import type {RunStep} from "../../../../shared/execution";
import {assertIndependentSceneExport} from "../../../../shared/scene-export.mjs";

export const revisionScopeSchema=z.object({
  mode:z.enum(["review","continuous","local_candidate"]),
  affected:z.array(z.string()), review_scenes:z.array(z.string()),
  boundaries:z.array(z.object({before:z.number(),after:z.number()})),
  reason:z.string(),
  dependency_changes:z.object({
    assets:z.array(z.object({id:z.string(),scenes:z.array(z.string())})),
    contact_steps:z.array(z.object({key:z.string(),scene_id:z.string(),dependents:z.array(z.object({key:z.string(),scene_id:z.string().optional()}))})),
    audio_review:z.boolean(),
    untracked_steps:z.array(z.string()),
  }).optional(),
});
type Shot={id:string;dur:number;carry?:{in?:string;out?:string;hold_frames?:number};
  performance_handoff?:unknown;transition_to_next?:unknown;performance_assets?:{actors?:{asset?:{id:string};inherited_from?:string;keys?:unknown[]}[]}};

// Suggestions only. Assembly still checks the receipt, source hashes, live
// timeline and audio. Unmapped notes cannot justify a local replacement.
export function revisionScope(shots:Shot[], marked:string[], ready:boolean, hasReceipt:boolean,
  crossSceneStyle:boolean):z.infer<typeof revisionScopeSchema> {
  const affected=new Set(marked), review=new Set(marked);
  const boundaries:{before:number;after:number}[]=[];
  let end=0, linked=false;
  for(const [i,shot] of shots.entries()){
    end+=shot.dur;
    const next=shots[i+1];
    if(!next || !(affected.has(shot.id)||affected.has(next.id)))continue;
    if(Number.isSafeInteger(end) && end>0 && next.dur>0)boundaries.push({before:end-1,after:end});
    if(crossSceneStyle||shot.carry?.out||shot.carry?.hold_frames||next.carry?.in||shot.performance_handoff){
      linked=true;
      review.add(shot.id);
      review.add(next.id);
    }
  }
  // A changed end pose may affect a later appearance even across an inserted cut.
  // Flag dependent scenes for review, never automatically rerender them.
  const carried=new Set<string>();
  for(const shot of shots)for(const actor of shot.performance_assets?.actors??[]){
    const id=actor.asset?.id;
    if(actor.inherited_from&&(affected.has(shot.id)||affected.has(actor.inherited_from)||
       (id!==undefined&&carried.has(actor.inherited_from+"/"+id)))){
      linked=true;review.add(shot.id);review.add(actor.inherited_from);
      // A no-key appearance passes its entrance pose through unchanged.
      // A later explicitly authored end pose may reconverge, so stop automatic
      // propagation there; the reviewer can inspect that shot separately.
      if(id!==undefined&&Array.isArray(actor.keys)&&!actor.keys.length)carried.add(shot.id+"/"+id);
    }
  }
  const result={affected:marked,review_scenes:shots.filter(s=>review.has(s.id)).map(s=>s.id),boundaries};
  if(!ready||!marked.length||shots.some(s=>!Number.isSafeInteger(s.dur)||s.dur<=0))
    return {...result,mode:"review",reason:"原件、画面定位或时长不完整，请先确认修改范围。"};
  try { assertIndependentSceneExport(shots,undefined); }
  catch { return {...result,mode:"continuous",reason:"存在非独立转场，应连续合成并复查切点。"}; }
  if(linked)return {...result,mode:"review",reason:"有跨镜衔接或风格要求，先对照相邻镜头和切点两侧。"};
  if(!hasReceipt||marked.length>=shots.length)
    return {...result,mode:"review",reason:"无匹配的组装凭据或已覆盖所有镜头，需核对源工程。"};
  return {...result,mode:"local_candidate",reason:"先做标记镜头的短样，复查切点和声音。拼装时仍须核对片段指纹与时间轴。"};
}

// User/AI must explicitly identify a shared asset or changed contact event.
// Read only frozen asset identity and actual execution edges; no title matching.
export function revisionDependencies(shots:Shot[],steps:RunStep[],marked:string[],changes:{asset_ids:string[];contact_step_keys:string[]}){
  const direct=new Set(marked);
  const known=new Set(shots.map(s=>s.id));
  const assets=[...new Set(changes.asset_ids)].map(id=>{
    const scenes=shots.filter(s=>s.performance_assets?.actors?.some(a=>a.asset?.id===id)).map(s=>s.id);
    if(!scenes.length)throw Error("冻结镜头未登记共享资产 "+id);
    for(const sid of scenes)direct.add(sid);
    return {id,scenes};
  });
  let audio_review=false;
  const untracked_steps:string[]=[];
  const contact_steps=[...new Set(changes.contact_step_keys)].map(key=>{
    const step=steps.find(s=>s.key===key);
    const scene_id=step?.motion_contacts?.scene_id;
    if(!scene_id||!known.has(scene_id))throw Error("找不到已登记触地事件及冻结镜头 "+key);
    direct.add(scene_id);
    const dependents=steps.filter(s=>s.motion_step_key===key).map(s=>{
      audio_review=true;
      const sid=s.capability_plan?.scene_id;
      if(!sid||!known.has(sid)){untracked_steps.push(s.key);return {key:s.key};}
      // The dependent audio/visual plan must be reviewed; the scene is
      // explicitly impacted, not assumed reusable merely because it is later.
      direct.add(sid);
      return {key:s.key,scene_id:sid};
    });
    return {key,scene_id,dependents};
  });
  return {marked:shots.filter(s=>direct.has(s.id)).map(s=>s.id),
    dependency_changes:{assets,contact_steps,audio_review,untracked_steps}};
}
