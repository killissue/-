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

import { sketchBlankBackground } from "./sketch-duration.mjs";
export { sketchBlankBackground, sketchRenderFrames } from "./sketch-duration.mjs";

export function sketchSectionAt(doc: SketchDocument, frame: number) {
  return doc.sections?.find(section => frame >= section.start && frame < section.end);
}

export function sketchEditSpace(doc: SketchDocument, frames: number): SketchDocument {
  if (doc.sections) return { ...doc, frames };
  const hasContent = doc.keyframes.length > 1 || doc.keyframes.some(frame =>
    frame.shapes.length || frame.note || frame.lockBackground || frame.background.toLowerCase() !== sketchBlankBackground.toLowerCase());
  if (!hasContent) return { ...doc, frames, sections: [], keyframes: doc.keyframes.slice(0, 1) };
  const id = doc.keyframes[0]!.id;
  return { ...doc, frames, sections: [{ id, start: 0, end: doc.frames }],
    keyframes: doc.keyframes.map(frame => ({ ...frame, section_id: id })) };
}

/** 片段内保持最后一帧；片段间和尾部预留区不继承任何元素或插值。 */
export function sketchFrameAt(doc:SketchDocument,time:number):SketchKeyframe {
  const section = sketchSectionAt(doc, time);
  if (doc.sections && !section) return {
    id: doc.keyframes[0]!.id, frame: Math.floor(time), background: sketchBlankBackground, lockBackground: false, note: "", shapes: [],
  };
  const keyframes = section ? doc.keyframes.filter(frame => frame.section_id === section.id) : doc.keyframes;
  const next=keyframes.findIndex(frame=>frame.frame>time);
  if(next<=0) return next<0 ? keyframes.at(-1)! : keyframes[0]!;
  const from=keyframes[next-1]!, to=keyframes[next]!;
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
