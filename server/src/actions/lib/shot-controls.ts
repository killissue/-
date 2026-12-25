import { z } from "../../../../runtime/actions";
import { checkedValues, defaults } from "../../../../shared/live-preview";
import { defaultShotTitle,shotAdapters,shotAdapterSchema,shotAdapterDescription,shotTitleSchema } from "../../../../shared/shot-adapters";
import { parseTimeline } from "../../../../shared/review-timeline";
import { digest, shotSource } from "../../../../scripts/lib/shot-source.mjs";
import { BusinessError } from "./audit";

export const enabled=()=>process.env.DIRECTOR_SHOT_CONTROLS==="1";
export const sceneId=z.string().min(1).max(160);
const values=z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/),z.number().finite());
const binding=z.strictObject({scene_id:sceneId,adapter:shotAdapterSchema.describe(shotAdapterDescription),values:values.optional(),title:shotTitleSchema.optional().describe("仅 wind-title：可绑定 1–7 字的新标题；省略采用库内原题。冻结后更换标题需重新建单")});
export const bindings=z.array(binding).min(1).max(32);
export const hash=z.string().regex(/^[a-f0-9]{64}$/);
const frozen=binding.extend({source_hash:hash,revision:hash,values,first_frame:z.number().int().nonnegative(),fps:z.number().positive(),frames:z.number().int().positive()});
export const summarySchema=z.object({
  status:z.enum(["bound","unbound","disabled","stale","unavailable"]),
  working_revision:hash.optional(),working_sequence:z.number().int().positive().optional(),
  objects:z.array(z.string()).optional(),revision:hash.optional(),reason:z.string().optional(),next:z.string()
});
export type Summary=z.infer<typeof summarySchema>;

export async function freezeShots(root:string,pack:object,items:z.infer<typeof bindings>) {
  if(!enabled()) throw new BusinessError("未启用镜头试改，请先配置 DIRECTOR_SHOT_CONTROLS=1");
  const timeline=parseTimeline(JSON.stringify(pack));
  if(new Set(items.map(x=>x.scene_id)).size!==items.length) throw new BusinessError("同一镜头不能重复绑定");
  return Promise.all(items.map(async item=>{
    const scene=timeline.scenes.find(s=>s.id===item.scene_id);
    const info=shotAdapters[item.adapter];
    if(!scene) throw new BusinessError("找不到绑定镜头 "+item.scene_id);
    if(scene.dur!==info.frames||timeline.fps!==info.fps)
      throw new BusinessError("镜头时钟不符，"+item.adapter+" 需要 "+info.frames+" 帧、"+info.fps+" fps，暂不支持变速");
    if(item.adapter!=="wind-title"&&item.title!==undefined)throw new BusinessError("title 仅适用于 wind-title");
    const base=checkedValues(info,{...defaults(info),...item.values});
    if(item.adapter==="wind-title"&&[...(item.title??defaultShotTitle)].length===1&&
      base.overlap!==defaults(info).overlap)throw new BusinessError("单字标题没有邻字惯性压缩，不可设置 overlap");
    const source_hash=await shotSource(root,item.adapter).catch(()=>{throw new BusinessError("请恢复可信场景及绘制依赖 "+item.adapter);});
    const record={scene_id:item.scene_id,adapter:item.adapter,values:base,...(item.adapter==="wind-title"&&{title:item.title??defaultShotTitle}),source_hash,
      first_frame:scene.start,fps:info.fps,frames:info.frames};
    return {...record,revision:digest(JSON.stringify(record))};
  }));
}

type Inspection={summary:Summary;bound?:z.infer<typeof frozen>};
export async function inspectShot(root:string,raw:unknown,scene:{id:string;start:number;dur:number},fps:number):Promise<Inspection>{
  if(!enabled()) return {summary:{status:"disabled",reason:"镜头试改未启用",next:"启用 DIRECTOR_SHOT_CONTROLS=1"}};
  const stale:Inspection={summary:{status:"stale",reason:"源码、参数或时钟与冻结版本不一致",next:"核对变更后重新绑定并建单"}};
  const parsed=z.array(frozen).max(32).safeParse(raw??[]);
  if(!parsed.success)return stale;
  const matches=parsed.data.filter(x=>x.scene_id===scene.id);
  const item=matches[0];
  if(!item) return {summary:{status:"unbound",reason:"未绑定可信绘制源码，视频或静帧只能定位和标注",next:"标注对象，或通过 createRun.shot_bindings 绑定源码"}};
  const {revision,...record}=item;
  const info=shotAdapters[item.adapter];
  if((item.adapter==="wind-title")!==(item.title!==undefined))return stale;
  if(matches.length!==1||scene.start!==item.first_frame||item.fps!==fps||scene.dur!==item.frames||
    info.fps!==fps||info.frames!==item.frames||revision!==digest(JSON.stringify(record)))return stale;
  try {
    checkedValues(info,item.values);
    if(item.adapter==="wind-title"&&[...item.title!].length===1&&item.values.overlap!==defaults(info).overlap)return stale;
  } catch {return stale;}
  try {
    if(await shotSource(root,item.adapter)!==item.source_hash)return stale;
  } catch {
    return {summary:{status:"unavailable",reason:"无法读取绘制源码或依赖",next:"恢复本机对应版本的场景文件"}};
  }
  return {bound:item,summary:{status:"bound",objects:[...new Set(info.controls.map(c=>c.object_id))],revision,next:"listShotControls"}};
}
