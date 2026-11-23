import type { SketchDocument, SketchKeyframe, SketchShape } from "./design-sketch";

const mix = (a:number,b:number,t:number) => a+(b-a)*t;
function mixColor(a:string,b:string,t:number) {
  return "#"+[1,3,5].map(index=>Math.round(mix(Number.parseInt(a.slice(index,index+2),16),
    Number.parseInt(b.slice(index,index+2),16),t)).toString(16).padStart(2,"0")).join("");
}

function blendShape(from: SketchShape, to: SketchShape, progress:number): SketchShape {
  return {...from,x:mix(from.x,to.x,progress),y:mix(from.y,to.y,progress),
    w:mix(from.w,to.w,progress),h:mix(from.h,to.h,progress),rotation:mix(from.rotation,to.rotation,progress),
    fill:mixColor(from.fill,to.fill,progress),stroke:mixColor(from.stroke,to.stroke,progress),opacity:mix(from.opacity,to.opacity,progress)};
}

/** Preserve every authored frame exactly. Between frames, hold draw order and interpolate matching shapes. */
export function sketchFrameAt(doc:SketchDocument,time:number):SketchKeyframe {
  const next=doc.keyframes.findIndex(frame=>frame.frame>time);
  if(next<=0) return next<0 ? doc.keyframes.at(-1)! : doc.keyframes[0]!;
  const from=doc.keyframes[next-1]!, to=doc.keyframes[next]!;
  if(time===from.frame) return from;
  const progress=(time-from.frame)/(to.frame-from.frame);
  const previous=new Set(from.shapes.map(shape=>shape.id));
  const shapes=from.shapes.map(shape=>{
    const match=to.shapes.find(item=>item.id===shape.id && item.kind===shape.kind);
    return match ? blendShape(shape,match,progress) : {...shape,opacity:shape.opacity*(1-progress)};
  });
  for(const shape of to.shapes) if(!previous.has(shape.id)) shapes.push({...shape,opacity:shape.opacity*progress});
  return {...from,background:mixColor(from.background,to.background,progress),shapes};
}
