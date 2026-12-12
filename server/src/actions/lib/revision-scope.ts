import {z} from "zod";
import {assertIndependentSceneExport} from "../../../../shared/scene-export.mjs";

export const revisionScopeSchema=z.object({
  mode:z.enum(["review","continuous","local_candidate"]),
  affected:z.array(z.string()), review_scenes:z.array(z.string()),
  boundaries:z.array(z.object({before:z.number(),after:z.number()})),
  reason:z.string(),
});
type Shot={id:string;dur:number;carry?:{in?:string;out?:string;hold_frames?:number};
  performance_handoff?:unknown;transition_to_next?:unknown};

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
