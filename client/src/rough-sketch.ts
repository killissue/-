import {roughSvgPaths} from "../../shared/rough-paths.mjs";
import type {SketchShape} from "../../shared/design-sketch";
// Preserve original editable geometry and local coordinate system; the
// sampled rough outline is presentation, not replacement vector geometry.
export function sketchRoughPaths(shape:SketchShape,w:number,h:number){
 const style=shape.rough;
 if(!style||shape.ink||!["rect","ellipse","line","arrow"].includes(shape.kind))return [];
 const common={...style,fill:shape.fill,stroke:shape.border?shape.stroke:"none",strokeWidth:2};
 if(shape.kind==="rect"){
  const r=Math.min(w,h,11);
  return roughSvgPaths(`M ${r} 0 H ${w-r} Q ${w} 0 ${w} ${r} V ${h-r} Q ${w} ${h} ${w-r} ${h} H ${r} Q 0 ${h} 0 ${h-r} V ${r} Q 0 0 ${r} 0 Z`,common);
 }
 if(shape.kind==="ellipse")return roughSvgPaths(`M 0 ${h/2} A ${w/2} ${h/2} 0 1 0 ${w} ${h/2} A ${w/2} ${h/2} 0 1 0 0 ${h/2} Z`,common);
 const bar=Math.max(3,Math.min(18,h*.18)),mid=h/2;
 const end=shape.kind==="arrow"?Math.max(0,w-bar*1.1):w;
 const main=roughSvgPaths(`M 0 ${mid} H ${end}`,{...common,fill:"none",stroke:shape.fill,strokeWidth:bar});
 return shape.kind==="arrow"?[...main,...roughSvgPaths(`M ${w-bar*2.4} ${mid-bar*1.6} L ${w} ${mid} L ${w-bar*2.4} ${mid+bar*1.6} Z`,{...common,fillStyle:"solid",stroke:"none"})]:main;
}
