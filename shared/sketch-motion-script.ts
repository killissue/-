import {z} from "zod";

const id=z.string().regex(/^[a-z0-9_-]{1,80}$/i);
const paramsSchema=z.strictObject({
  curve:z.number().int().min(0).max(3).describe("0 顺势制动、1 中段提速、2 柔和接力、3 匀速巡航；选择手感而不是质量等级"),
  start:z.number().min(0).max(14400).describe("相对起始关键帧的延迟（帧）；秒=帧/fps"),gap:z.number().min(0).max(14400).describe("相邻目标错峰间隔（帧）；0 表示同步"),
  duration:z.number().min(1).max(14400).describe("单个目标动作时长（帧）；秒=帧/fps"),direction:z.enum(["forward","back","out","in"]).describe("顺序、逆序、由中心向外、由外向中心；targets 数组决定顺序"),on:z.boolean().describe("false 保留脚本但暂时不改变原画"),
});
export const staggerFileSchema=z.strictObject({format:z.literal("forma-stagger-study/1"),params:paramsSchema});
export const motionScriptSchema=z.strictObject({
  id,anchor_id:id.describe("起始关键帧 ID（例如 frame-0），不是元素 ID；目标必须在该帧存在"),targets:z.array(id).min(1).max(256).describe("该关键帧中的元素 ID，数组顺序用于错峰"),effect:z.enum(["blind","lamp","fade","wind"]).describe("百叶收拢、灯柱生长、淡入、风吹立体字"),params:paramsSchema,
  wind_options:z.strictObject({wind:z.number().min(.3).max(1.4),overlap:z.number().min(0).max(1.3),shadowDepth:z.number().min(0).max(1.25),fade:z.number().min(0).max(1)}).optional(),
});
export type MotionScript=z.infer<typeof motionScriptSchema>;
// Input-only seconds representation. Persist the same native frame-based
// script after conversion at this document's FPS; nothing changes in playback.
export const motionScriptSecondsSchema=motionScriptSchema.omit({params:true}).extend({
 params_seconds:z.strictObject({
  curve:paramsSchema.shape.curve,direction:paramsSchema.shape.direction,on:paramsSchema.shape.on,
  start_s:z.number().min(0).max(14400).describe("相对锚点延迟秒数"),
  gap_s:z.number().min(0).max(14400).describe("相邻目标的错峰秒数"),
  duration_s:z.number().positive().max(14400).describe("单目标动画秒数；至少一帧")
 })
});
export const motionScriptInputSchema=z.union([motionScriptSchema,motionScriptSecondsSchema]);
export function normalizeMotionScript(input:z.infer<typeof motionScriptInputSchema>,fps:number):MotionScript{
 if("params" in input)return motionScriptSchema.parse(input);
 if(!Number.isInteger(fps)||fps<1||fps>120)throw Error("转换动作时长需要有效草图 fps");
 const {params_seconds,...rest}=input;
 const {start_s,gap_s,duration_s,...values}=params_seconds;
 const start=start_s*fps,gap=gap_s*fps,duration=duration_s*fps;
 if(duration<1||Math.max(start,gap,duration)>14400)throw Error("秒数换算后超出动作帧范围；持续时间至少一帧，最大 14400 帧");
 return motionScriptSchema.parse({...rest,params:{...values,start,gap,duration}});
}

export type StaggerParams=z.infer<typeof paramsSchema>;
export const rhythms=[
  {title:"顺势制动",start:3,gap:4,duration:18},
  {title:"中段提速",start:3,gap:4.2,duration:18.6},
  {title:"柔和接力",start:3,gap:61.2/13,duration:15},
  {title:"匀速巡航",start:1.05,gap:61.8/13,duration:18.3},
];
export function preset(curve:number):StaggerParams {
  const {start,gap,duration}=rhythms[curve]!;
  return {curve,start,gap,duration,direction:"forward",on:true};
}

// Keep this function self-contained. The optional ES module exports the same sampler.
export function sample(p:StaggerParams,i:number,frame:number,count=14){
  if(!p.on)return 0;
  const n=count-1;
  const k=p.direction==="back"?n-i:p.direction==="out"?Math.abs(2*i-n)-n%2:
    p.direction==="in"?n-Math.abs(2*i-n):i;
  let d=k/Math.max(1,n);
  if(p.curve===1)d*=1+.30*(1-d)*(1-2*d);
  if(p.curve===2)d+=.08/2.04*Math.sin(2*Math.PI*d);
  if(p.curve===3)d+=.12*Math.sin(2*Math.PI*d)/(2*Math.PI);
  const u=Math.min(1,Math.max(0,(frame-(p.start+p.gap*n*d))/p.duration));
  if(u===0||u===1)return u;
  if(p.curve===1)return u<.5?u**3*(20+u*(-45+u*(36-10*u))):1-(1-u)**4*(1+4*u+10*u*u);
  if(p.curve===2){const v=u+.18*u*(1-u);return v*v*(3-2*v)}
  if(p.curve===3){
    const r=(x:number,b:number)=>x*x*x/(b*b)*(1-.5*x/b),v=1/(1-(.31+.42)/2);
    return v*(u<.31?r(u,.31):u<=.58?u-.31/2:1/v-r(1-u,.42));
  }
  return u*u*(3-2*u)+1.1*(u*(1-u))**2;
}
export function staggerModule(params:StaggerParams,fps:number,count:number){
  return [
    "export const params="+JSON.stringify(params)+";",
    "export const sample="+sample.toString()+";",
    "export function value(index,seconds,count="+count+"){return sample(params,index,seconds*"+fps+",count)}",
  ].join("\n");
}

type BindingKeyframe={id:string;section_id?:string;shapes:{id:string}[]};
type Bindings={keyframes:BindingKeyframe[];motion_scripts?:MotionScript[]};
export type SketchBindingIssue={index:number;field:"id"|"anchor_id"|"targets";message:string};
export function sketchBindingIssues(doc:Bindings):SketchBindingIssue[]{
 const ids=new Set<string>(),used=new Set<string>(),issues:SketchBindingIssue[]=[];
 for(const [index,script] of (doc.motion_scripts??[]).entries()){
  const anchor=doc.keyframes.find(k=>k.id===script.anchor_id);
  if(ids.has(script.id))issues.push({index,field:"id",message:"脚本 ID 重复："+script.id});
  ids.add(script.id);
  if(!anchor){
   issues.push({index,field:"anchor_id",message:"anchor_id 应为关键帧 ID，而不是元素 ID；不存在："+script.anchor_id+"。可用："+doc.keyframes.map(k=>k.id).slice(0,24).join("、")});continue;
  }
  const available=new Set(anchor.shapes.map(s=>s.id));
  for(const target of script.targets){
   const key=(anchor.section_id??"")+":"+target;
   if(!available.has(target))issues.push({index,field:"targets",message:"脚本 "+script.id+" 的目标 "+target+" 不在关键帧 "+anchor.id+"；可用元素："+anchor.shapes.map(s=>s.id).slice(0,24).join("、")});
   else if(used.has(key))issues.push({index,field:"targets",message:"同片段内元素 "+target+" 已绑定脚本，不能重复绑定"});
   used.add(key);
  }
 }
 return issues;
}
export function validBindings(doc:Bindings){return sketchBindingIssues(doc).length===0;}
export function assertSketchBindings(doc:Bindings){
 const issues=sketchBindingIssues(doc);if(issues.length)throw new Error(issues.map(x=>x.message).join("；"));
}

export function settledFrame(params:StaggerParams,count:number){
  const p={...params,on:true};
  let low=0,high=Math.ceil(p.start+p.gap*Math.max(0,count-1)+p.duration)+1;
  const last=p.direction==="in"?Math.floor(count/2):p.direction==="back"?0:count-1;
  while(low<high){
    const mid=Math.floor((low+high)/2);
    if(sample(p,last,mid,count)>=1-1e-9)high=mid;
    else low=mid+1;
  }
  return low;
}
