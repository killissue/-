import type {SketchDocument, SketchKeyframe, SketchShape} from "./design-sketch";
import {windTitlePoses,defaultWind} from "./sketch-wind";
import {
  assertSketchBindings, sample, settledFrame,
  type MotionScript,
} from "./sketch-motion-script";

export {
  staggerFileSchema, motionScriptSchema, motionScriptSecondsSchema, motionScriptInputSchema,
  normalizeMotionScript, rhythms, preset, sample, staggerModule, sketchBindingIssues, validBindings,
  assertSketchBindings, settledFrame,
  type MotionScript, type StaggerParams, type SketchBindingIssue,
} from "./sketch-motion-script";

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
  const wind=new Map<string,SketchShape[]>();
  for(const script of doc.motion_scripts){
    if(!script.params.on)continue;
    const anchor=doc.keyframes.find(k=>k.id===script.anchor_id);
    if(!anchor||anchor.section_id!==base.section_id||time<anchor.frame)continue;
    if(script.effect==="wind"){
      const glyphs=script.targets.map(id=>base.shapes.find(s=>s.id===id));
      if(glyphs.some(g=>!g||g.kind!=="text"||g.locks.color||g.locks.position))continue;
      const sec=Math.min(4.8,Math.max(0,(time-anchor.frame-script.params.start)/script.params.duration*4.8));
      for(const [id,layers] of windTitlePoses(doc,glyphs as SketchShape[],sec,script.wind_options??defaultWind))wind.set(id,layers);
      continue;
    }
    script.targets.forEach((id,i)=>poses.set(id,{effect:script.effect,v:sample(script.params,i,time-anchor.frame,script.targets.length)}));
  }
  if(!poses.size&&!wind.size)return base;
  return {...base,shapes:base.shapes.flatMap(shape=>{
    const layers=wind.get(shape.id);if(layers)return layers;
    const action=poses.get(shape.id);
    return [action?pose(shape,action.effect,action.v):shape];
  })};
}

// Validate the whole proposed binding set before adjusting any duration.
export function bindScripts(doc:SketchDocument,scripts:readonly MotionScript[]):SketchDocument{
 const changed=new Set(scripts.map(script=>script.id));
 if(changed.size!==scripts.length)throw new Error("同一次脚本更新中 ID 不得重复");
 const motion_scripts=[...(doc.motion_scripts??[]).filter(s=>!changed.has(s.id)),...scripts];
 if(motion_scripts.length>24)throw new Error("草图最多保存 24 个动作脚本");
 assertSketchBindings({...doc,motion_scripts});
 let frames=doc.frames,sections=doc.sections?.map(s=>({...s}));
 for(const script of scripts){
  const anchor=doc.keyframes.find(k=>k.id===script.anchor_id)!; // validated above
  const end=anchor.frame+settledFrame(script.params,script.targets.length)+1;
  const limit=sections?.find(s=>s.start>anchor.frame)?.start??14400;
  const until=script.params.on?Math.min(limit,end):0;
  frames=Math.max(frames,until);
  sections=sections?.map(s=>s.id===anchor.section_id?{...s,end:Math.max(s.end,until)}:s);
 }
 return {...doc,frames,...(sections?{sections}:{}),motion_scripts};
}
export function bindScript(doc:SketchDocument,script:MotionScript):SketchDocument{return bindScripts(doc,[script]);}
