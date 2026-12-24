import {defaultSketchLight,type SketchLight,type SketchShape} from "./design-sketch";

/** Effective shadow parameters in the common SVG viewBox. Old documents with
 * no light/cast keep the original element-local filter, including rotation. */
export function resolveSketchCast(light:SketchLight|undefined,shape:Pick<SketchShape,"rotation"|"shadow"|"cast">){
 const enabled=shape.cast?.enabled??shape.shadow;
 if(!enabled)return null;
 const base=light??defaultSketchLight,cast=shape.cast;
 const distance=cast?.distance??1,blur=base.blur*(cast?.blur??1);
 const opacity=Math.min(1,base.opacity*(cast?.strength??1));
 if(opacity===0)return null;
 const worldDx=base.dx*distance,worldDy=base.dy*distance;
 const legacy=!light&&!cast,angle=shape.rotation*Math.PI/180;
 // The SVG element is rotated about its center. Counterrotate the offset for
 // a shared document light, so a turned object still casts in the same global direction.
 const dx=legacy?worldDx:worldDx*Math.cos(angle)+worldDy*Math.sin(angle);
 const dy=legacy?worldDy:-worldDx*Math.sin(angle)+worldDy*Math.cos(angle);
 return {legacy,dx,dy,worldDx:legacy?dx*Math.cos(angle)-dy*Math.sin(angle):worldDx,
   worldDy:legacy?dx*Math.sin(angle)+dy*Math.cos(angle):worldDy,blur,opacity,color:base.color};
}

/** A document-light edit must not indirectly change protected color/appearance.
 * Names are provided for the editing surface's actionable error. */
export function lockedSketchCastChanges(doc:import("./design-sketch").SketchDocument,next:SketchLight|undefined){
 const changed=new Set<string>();
 if(JSON.stringify(doc.light)===JSON.stringify(next))return [];
 for(const frame of doc.keyframes)for(const shape of frame.shapes)if(shape.locks.color
    &&JSON.stringify(resolveSketchCast(doc.light,shape))!==JSON.stringify(resolveSketchCast(next,shape))) changed.add(shape.name);
 return [...changed];
}
