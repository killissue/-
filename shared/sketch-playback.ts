import {defaultSketchSurface,type SketchDocument,type SketchKeyframe,type SketchShape} from "./design-sketch";

import {applyScripts} from "./sketch-scripts";
import {progressAt,verticalPosition} from "./sketch-motion";

const mix = (a:number,b:number,t:number) => a+(b-a)*t;
function mixColor(a:string,b:string,t:number,interpolate:typeof mix) {
  return "#"+[1,3,5].map(index=>Math.round(interpolate(Number.parseInt(a.slice(index,index+2),16),
    Number.parseInt(b.slice(index,index+2),16),t)).toString(16).padStart(2,"0")).join("");
}

// Choose the shortest turn across the -180°/180° seam and keep samples valid
// when the editor copies an interpolated pose into a stored keyframe.
function mixOrientation(a:number,b:number,t:number,interpolate:typeof mix) {
  const difference=b-a;
  const turn=difference>180 ? difference-360 : difference< -180 ? difference+360 : difference;
  const angle=interpolate(a,a+turn,t);
  return angle>180 ? angle-360 : angle< -180 ? angle+360 : angle;
}

export function blendShape(from:SketchShape,to:SketchShape,t:number,seconds:number,interpolate:typeof mix=mix):SketchShape {
  if(t<=0)return from;
  if(t>=1)return to;
  const progress=to.motion?progressAt(t,to.motion.curve):t;
  const h=interpolate(from.h,to.h,progress);
  const y=to.motion?verticalPosition(from,to,t,seconds,h,progress):interpolate(from.y,to.y,progress);
  const a=from.surface??defaultSketchSurface;
  const b=to.surface??defaultSketchSurface;
  // Presets and mesh topology are discrete; continuous parameters animate
  // only while both ends use the same underlying material/texture or mesh.
  const changingSurface=a.roughness!==b.roughness||a.textureStrength!==b.textureStrength||a.textureScale!==b.textureScale;
  const surface=changingSurface && a.material===b.material && a.texture===b.texture ? {
    ...a,roughness:interpolate(a.roughness,b.roughness,progress),
    textureStrength:interpolate(a.textureStrength,b.textureStrength,progress),
    textureScale:interpolate(a.textureScale,b.textureScale,progress),
  } : from.surface;
  const p=from.primitive,q=to.primitive;
  const primitive=p&&q&&p.kind===q.kind&&
    (p.rotationX!==q.rotationX||p.rotationY!==q.rotationY||p.rotationZ!==q.rotationZ) ? {
    ...p,rotationX:mixOrientation(p.rotationX,q.rotationX,progress,interpolate),
    rotationY:mixOrientation(p.rotationY,q.rotationY,progress,interpolate),
    rotationZ:mixOrientation(p.rotationZ,q.rotationZ,progress,interpolate),
  } : p;
  return {...from,x:interpolate(from.x,to.x,progress),y,
    w:interpolate(from.w,to.w,progress),h,rotation:interpolate(from.rotation,to.rotation,progress),
    fill:mixColor(from.fill,to.fill,progress,interpolate),stroke:mixColor(from.stroke,to.stroke,progress,interpolate),
    opacity:interpolate(from.opacity,to.opacity,progress),...(surface?{surface}:{}),...(primitive?{primitive}:{})};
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
export function sketchBaseFrameAt(doc:SketchDocument,time:number,interpolate:typeof mix=mix):SketchKeyframe {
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
    return match ? blendShape(shape,match,progress,(to.frame-from.frame)/doc.fps,interpolate) : {...shape,opacity:interpolate(shape.opacity,0,progress)};
  });
  for(const shape of to.shapes) if(!previous.has(shape.id)) shapes.push({...shape,opacity:interpolate(0,shape.opacity,progress)});
  return {...from,background:mixColor(from.background,to.background,progress,interpolate),shapes};
}

export function sketchFrameAt(doc:SketchDocument,time:number,interpolate:typeof mix=mix):SketchKeyframe {
  return applyScripts(doc,sketchBaseFrameAt(doc,time,interpolate),time);
}
