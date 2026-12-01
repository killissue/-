import { sketchHeights, type SketchDocument, type SketchShape } from "./design-sketch";

export type SketchPoint = {x:number;y:number};
export const sketchShapeDrag = "application/x-director-sketch-shape";
export const sketchCollectionDrag = "application/x-director-sketch-collection";
const clamp = (n:number, lo:number, hi:number) => Math.max(lo,Math.min(hi,n));

export function sketchBox(start:SketchPoint,end:SketchPoint) {
  return {x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),w:Math.abs(start.x-end.x),h:Math.abs(start.y-end.y)};
}

export function sketchIdsInBox(shapes:SketchShape[],box:ReturnType<typeof sketchBox>,aspect:SketchDocument["aspect"]) {
  // Compare the selection rectangle to the rotated element's visible bounds.
  const ratio = sketchHeights[aspect] / 1000;
  return shapes.filter(shape=>{
    const theta=shape.rotation*Math.PI/180, c=Math.abs(Math.cos(theta)), s=Math.abs(Math.sin(theta));
    const cx=shape.x+shape.w/2, cy=shape.y+shape.h/2;
    const rx=(shape.w*c+shape.h*ratio*s)/2, ry=(shape.h*c+shape.w/ratio*s)/2;
    return cx+rx>=box.x && cx-rx<=box.x+box.w && cy+ry>=box.y && cy-ry<=box.y+box.h;
  }).map(shape=>shape.id);
}

export function placeSketchShapes(shapes:SketchShape[],at:SketchPoint) {
  if (!shapes.length) return [];
  const left=Math.min(...shapes.map(s=>s.x)), right=Math.max(...shapes.map(s=>s.x+s.w));
  const top=Math.min(...shapes.map(s=>s.y)), bottom=Math.max(...shapes.map(s=>s.y+s.h));
  const dx=clamp(at.x-(left+right)/2,-left,100-right);
  const dy=clamp(at.y-(top+bottom)/2,-top,100-bottom);
  return shapes.map(shape=>({...shape,x:Math.max(0,shape.x+dx),y:Math.max(0,shape.y+dy)}));
}
