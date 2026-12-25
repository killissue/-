import reference from "../library/guides/design-assets/wind-title/canvas.json";
import type {SketchDocument,SketchShape} from "./design-sketch";
import {defaultShotTitle,shotTitleSchema} from "./wind-title-controls";
import {applyScripts} from "./sketch-scripts";
import type {WindOptions} from "./sketch-wind";

// Only the trusted reference composition is executable. The user can freeze
// another bounded title as plain data, before making numeric shot revisions.
const doc=reference.sketch as SketchDocument;
const anchor=doc.keyframes[0]!;
const script=doc.motion_scripts![0]!;
const seed=script.targets.map(id=>anchor.shapes.find(shape=>shape.id===id)!);
const center=(seed[0]!.x+seed[0]!.w/2+seed.at(-1)!.x+seed.at(-1)!.w/2)/2;
const gap=seed[1]!.x-seed[0]!.x;

export function windShotGlyphs(title=defaultShotTitle):SketchShape[]{
  const chars=[...shotTitleSchema.parse(title)];
  if(title===defaultShotTitle)return seed.map(shape=>({...shape}));
  const scale=Math.min(1,seed.length/chars.length),base=seed[0]!;
  return chars.map((char,i)=>({
    ...base,id:"wind-shot-glyph-"+i,text:char,name:char,
    x:center+(i-(chars.length-1)/2)*gap*scale-base.w*scale/2,
    y:base.y+(base.h-base.h*scale)/2,w:base.w*scale,h:base.h*scale,
    fontSize:base.fontSize!*scale,
  }));
}

// Same native continuous wind integration, layer offsets, rotation, thickness
// and shadow recipe as the design canvas. Painter differences are isolated in
// the synchronous Canvas2D preview; this is not an SVG master renderer.
export function windShotDocument(glyphs:SketchShape[],options:WindOptions):SketchDocument{
  return {...doc,keyframes:[{...anchor,shapes:[...glyphs].reverse()}],
    motion_scripts:[{...script,targets:glyphs.map(g=>g.id),wind_options:options}]};
}
export function windShotFrame(glyphs:SketchShape[],frame:number,options:WindOptions){
  const native=windShotDocument(glyphs,options);
  return {...applyScripts(native,native.keyframes[0]!,frame),light:native.light!};
}
