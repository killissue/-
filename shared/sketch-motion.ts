import type {MotionReference, SketchDocument, SketchMotion, SketchShape} from "./design-sketch";

export const linearMotion:SketchMotion={kind:"tween",curve:[0,0,1,1],gravity:6,bounce:.32};
export const motionNames={tween:"变速曲线",fall:"重力下落",arc:"抛物线"};

function cubic(t:number,a:number,b:number){
  const u=1-t;
  return 3*u*u*t*a+3*u*t*t*b+t*t*t;
}
// The horizontal coordinate is time. Invert x before evaluating the progress axis.
export function progressAt(t:number,[x1,y1,x2,y2]:SketchMotion["curve"]){
  if(t<=0)return 0;
  if(t>=1)return 1;
  if(x1===y1&&x2===y2)return t;
  let lo=0,hi=1;
  for(let i=0;i<24;i++){
    const mid=(lo+hi)/2;
    if(cubic(mid,x1,x2)<t)lo=mid;else hi=mid;
  }
  return cubic((lo+hi)/2,y1,y2);
}

// Positions use percent of canvas height. Gravity is in canvas heights per second².
// Sum of free fall plus all rebound flights = impact * (1+e)/(1-e).
export function fallTiming(distance:number,seconds:number,motion:SketchMotion){
  const e=motion.bounce;
  const minimum=2*Math.max(0,distance)/100*((1+e)/((1-e)*seconds))**2;
  const gravity=Math.max(motion.gravity,minimum);
  return {gravity,impact:Math.sqrt(2*Math.max(0,distance)/(gravity*100))};
}
export function verticalPosition(from:SketchShape,to:SketchShape,t:number,seconds:number,height:number,progress:number){
  const m=to.motion;
  if(m?.kind==="arc"&&m.path_lift!==undefined)
    return from.y+from.h+(to.y+to.h-from.y-from.h)*progress-height-4*m.path_lift*progress*(1-progress);
  if(!m||m.kind==="tween")return from.y+(to.y-from.y)*progress;
  const a=from.y+from.h,b=to.y+to.h;
  if(m.kind==="arc")return a+(b-a)*t-50*m.gravity*seconds**2*t*(1-t)-height;
  if(b<=a)return from.y+(to.y-from.y)*progress;
  const {gravity,impact}=fallTiming(b-a,seconds,m);
  let time=t*seconds;
  if(time<impact)return a+50*gravity*time*time-height;
  time-=impact;
  let flight=2*impact*m.bounce;
  while(flight>1e-6){
    if(time<flight)return b-50*gravity*time*(flight-time)-height;
    time-=flight;flight*=m.bounce;
  }
  return b-height;
}

export function motionIntervals(doc:SketchDocument){
  return doc.keyframes.flatMap((end,i)=>{
    const start=doc.keyframes[i-1];
    if(!start||start.section_id!==end.section_id)return [];
    return end.shapes.flatMap(to=>{
      const from=start.shapes.find(s=>s.id===to.id&&s.kind===to.kind);
      return from?[{start,end,from,to}]:[];
    });
  });
}
export function motionReferences(doc:SketchDocument,sketch_id:string,design_revision:number):MotionReference[]{
  return motionIntervals(doc).filter(({from,to})=>to.motion||
    (["x","y","w","h","rotation","fill","stroke","opacity"] as const).some(k=>from[k]!==to[k]))
    .map(({from,to,start,end})=>({sketch_id,design_revision,shape_id:to.id,end_id:end.id,title:doc.title,
      start:start.frame,end:end.frame,from,to,background:start.background,fps:doc.fps,aspect:doc.aspect,...(doc.light?{light:doc.light}:{})}));
}
export function motionSummary(r:MotionReference){
  const m=r.to.motion??linearMotion;
  const distance=r.to.y+r.to.h-r.from.y-r.from.h;
  const sec=(r.end-r.start)/r.fps;
  const info=fallTiming(distance,sec,m);
  const g=m.kind==="fall"?info.gravity:m.gravity;
  const physics=m.kind==="fall"&&distance<=0?" · 无落差，按曲线移动":m.kind==="arc"&&m.path_lift!==undefined?" · 弧高 "+m.path_lift+"%":m.kind==="tween"?"":" · 重力 "+Number(g.toFixed(2))+" 画高/秒²"+
    (m.kind==="fall"?" · 回弹 "+Math.round(m.bounce*100)+"%":"");
  return motionNames[m.kind]+" · "+sec.toFixed(2)+" 秒"+physics;
}
