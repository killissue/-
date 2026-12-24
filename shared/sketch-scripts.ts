import {z} from "zod";
import type {SketchDocument, SketchKeyframe, SketchShape} from "./design-sketch";

const id=z.string().regex(/^[a-z0-9_-]{1,80}$/i);
const paramsSchema=z.strictObject({
  curve:z.number().int().min(0).max(3),
  start:z.number().min(0).max(14400),gap:z.number().min(0).max(14400),
  duration:z.number().min(1).max(14400),direction:z.enum(["forward","back","out","in"]),on:z.boolean(),
});
export const staggerFileSchema=z.strictObject({format:z.literal("forma-stagger-study/1"),params:paramsSchema});
export const motionScriptSchema=z.strictObject({
  id,anchor_id:id,targets:z.array(id).min(1).max(256),effect:z.enum(["blind","lamp","fade"]),params:paramsSchema,
});
export type MotionScript=z.infer<typeof motionScriptSchema>;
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

type Bindings={keyframes:SketchKeyframe[];motion_scripts?:MotionScript[]};
export function validBindings(doc:Bindings){
  const ids=new Set<string>(),used=new Set<string>();
  for(const script of doc.motion_scripts??[]){
    const anchor=doc.keyframes.find(k=>k.id===script.anchor_id);
    if(!anchor||ids.has(script.id))return false;
    ids.add(script.id);
    const available=new Set(anchor.shapes.map(s=>s.id));
    for(const target of script.targets){
      const key=(anchor.section_id??"")+":"+target;
      if(!available.has(target)||used.has(key))return false;
      used.add(key);
    }
  }
  return true;
}

// Removing a layer or its anchor must remain one undoable document edit.
export function pruneBindings(doc:SketchDocument):SketchDocument{
  if(!doc.motion_scripts)return doc;
  const {motion_scripts,...rest}=doc;
  const kept=motion_scripts.flatMap(script=>{
    const anchor=doc.keyframes.find(k=>k.id===script.anchor_id);
    const targets=script.targets.filter(id=>anchor?.shapes.some(s=>s.id===id));
    return targets.length?[{...script,targets}]:[];
  });
  return kept.length?{...rest,motion_scripts:kept}:rest;
}

function pose(shape:SketchShape,effect:MotionScript["effect"],v:number):SketchShape{
  if(shape.locks.color)return shape;
  if(effect==="fade")return {...shape,opacity:shape.opacity*v};
  if(shape.locks.position)return shape;
  if(effect==="lamp"){
    const h=2+(shape.h-2)*v;
    return {...shape,h,y:shape.y+(shape.h-h),opacity:shape.opacity*(.2+.8*v)};
  }
  const width=shape.w*Math.cos(v*88*Math.PI/180);
  const w=Math.max(2,width);
  return {...shape,w,x:shape.x+(shape.w-w)/2,opacity:shape.opacity*Math.min(1,width/2)};
}
export function applyScripts(doc:SketchDocument,base:SketchKeyframe,time:number):SketchKeyframe{
  if(!doc.motion_scripts?.length||!base.shapes.length)return base;
  const poses=new Map<string,{effect:MotionScript["effect"];v:number}>();
  for(const script of doc.motion_scripts){
    if(!script.params.on)continue;
    const anchor=doc.keyframes.find(k=>k.id===script.anchor_id);
    if(!anchor||anchor.section_id!==base.section_id||time<anchor.frame)continue;
    script.targets.forEach((id,i)=>poses.set(id,{effect:script.effect,v:sample(script.params,i,time-anchor.frame,script.targets.length)}));
  }
  if(!poses.size)return base;
  return {...base,shapes:base.shapes.map(shape=>{
    const action=poses.get(shape.id);
    return action?pose(shape,action.effect,action.v):shape;
  })};
}

// Return the first fully settled frame, including mirrored pairs and fractional offsets.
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
export function bindScript(doc:SketchDocument,script:MotionScript):SketchDocument{
  const other=doc.motion_scripts?.filter(s=>s.id!==script.id)??[];
  const anchor=doc.keyframes.find(k=>k.id===script.anchor_id)!;
  const end=anchor.frame+settledFrame(script.params,script.targets.length)+1;
  const limit=doc.sections?.find(s=>s.start>anchor.frame)?.start??14400;
  const until=script.params.on?Math.min(limit,end):0;
  const sections=doc.sections?.map(s=>s.id===anchor.section_id?{...s,end:Math.max(s.end,until)}:s);
  return {...doc,frames:Math.max(doc.frames,until),...(sections?{sections}:{}),motion_scripts:[...other,script]};
}
