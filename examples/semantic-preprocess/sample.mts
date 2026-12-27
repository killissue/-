// Authored external-AI candidate for the actual existing rule-adventure text.
// This is not a transcript of an online model call. The same material doubles
// as a deterministic fixture for the native model bridge & browser checks.
import {readFileSync} from "node:fs";
import rawTrack from "../rule-adventure/event-track.json";
import type {PreprocessContext} from "../../server/src/semantic-preprocess";
const full=readFileSync(new URL("../rule-adventure/manuscript.md",import.meta.url),"utf8");
export const manuscript=full.slice(full.indexOf("## 1."),full.indexOf("创作边界：")).replace(/^## .*$/gm,"").trim();
const objects=[["robot","机器人","小机器人背着一块亮着暖光的电池"],["beam","横梁与固定支点","一根横梁通过支点悬起闸门"],["weight","可滑动配重","轨道上的配重"],["gate","温室闸门","一道沉重的闸门"],["battery","电池","一块亮着暖光的电池"],["plant","幼苗","一株低垂的幼苗"]] as const;
const beats=[["push","推门失败","门纹丝不动"],["first-crank","第一次移动配重","配重移向外侧一小段"],["lift","闸门抬升","闸门随之抬升"],["latch","限位锁止","限位锁扣住横梁"],["cross","机器人通过","机器人穿过闸门"],["power","接通电池","上方的灯亮起"]] as const;
const edges=[
 ["watches","robot","plant","looks_at","它看见一株低垂的幼苗","机器人隔门观察目标"],
 ["weight-on-beam","weight","beam","bound_to","另一侧轨道上的配重","配重沿横梁滑动，不是固定焊死"],
 ["gate-by-beam","gate","beam","bound_to","一根横梁通过支点悬起闸门","右端上扬时门抬升"],
 ["battery-initially-carried","battery","robot","bound_to","小机器人背着一块亮着暖光的电池","仅为初始携带关系，接通时转交"],
 ["failure-first","push","first-crank","before","机器人走到手摇器旁","推不开才改用机关"],
 ["trial-before-lift","first-crank","lift","before","但门仍在原位","第一次不足，继续移远才打开"],
 ["lift-before-lock","lift","latch","before","限位锁扣住横梁","先抬升，才锁止"],
 ["lock-before-cross","latch","cross","before","确认通路已开","先确认锁止再穿过"],
 ["cross-before-power","cross","power","before","把电池插进幼苗旁的底座","通行之后才接通补光灯"]
] as const;
const claim=(target:"node"|"edge"|"object"|"event",id:string,quote:string,note:string)=>({target,id,source:"text" as const,quote,note});
export function graphContent(version:number){
 return {graph:{script_version:version,nodes:[...objects.map(([id,label])=>({id,label,kind:"object" as const})),...beats.map(([id,label])=>({id,label,kind:"beat" as const}))],edges:edges.map(([id,from,to,kind,,note])=>({id,from,to,kind,note}))},
 claims:[...objects.map(([id,label,q])=>claim("node",id,q,label)),...beats.map(([id,label,q])=>claim("node",id,q,label)),...edges.map(([id,,,,q,note])=>claim("edge",id,q,note))]};
}
const eventQuotes:Record<string,string>={
 approach:"它眼睛亮了亮，加快脚步",look:"它看见一株低垂的幼苗",push:"它伸手推闸门",recoil:"机器人反而向后踉跄",inspect:"抬头环顾",
 "walk-to-crank":"机器人走到手摇器旁","first-crank":"配重移向外侧一小段","first-fail":"但门仍在原位","second-crank":"机器人继续转动手轮",
 lift:"横梁左端下降，右端上扬，闸门随之抬升",latch:"限位锁扣住横梁",cross:"机器人穿过闸门",insert:"把电池插进幼苗旁的底座",
 power:"上方的灯亮起",unfurl:"叶片舒展",sit:"机器人坐下来，眼睛弯成笑意"
};
export function progressionContent(ctx:Pick<PreprocessContext,"basis"|"graph">){
 const track=structuredClone(rawTrack);
 const linked=ctx.basis.use_graph;
 if(linked)track.objects=track.objects.map(o=>({...o,graph_node:o.id}));
 const claims=[...objects.map(([id,label,q])=>claim("object",id,q,label)),...track.events.map(e=>e.id==="look"?{target:"event",id:e.id,source:"assumption",quote:null,note:"为读懂目标添加短暂停顿，原文只有看见幼苗的动作；具体帧号属作者编排。"}:claim("event",e.id,eventQuotes[e.id]!,e.label+"；时间为既定26秒镜头内的编排提案。"))];
 return {track:{script_version:ctx.basis.script_version,...(linked?{graph_revision:ctx.graph!.graph_revision}:{}),track},claims};
}
export function shots(){return rawTrack.shots}
