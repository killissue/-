// Stable, bounded information about failed canvas mutations. No user-authored
// document or raw JS stack is returned in an error.
export type CanvasWriteDetail={
 code:"canvas_invalid_parameters"|"canvas_revision_conflict"|"canvas_write_rejected";
 message_zh:string;
 field?:string[];
 expected?:number;
 got?:number;
 revision?:number;
 sketch_revision?:number;
 session?:{id:string;status:string};
 applied:[];rejected:string[];fix_hint:string;
};
export class CanvasWriteError extends Error{
 override name="CanvasWriteError";
 readonly detail:CanvasWriteDetail;
 constructor(detail:Omit<CanvasWriteDetail,"applied">){
  super(detail.message_zh);
  this.detail={...detail,applied:[]};
 }
}

/** IDs are bounded and whitelisted; no user-authored text is echoed. */
export function canvasSubmittedIds(input:unknown):string[]{
 const raw=input&&typeof input==="object"?input as Record<string,any>:{};
 const step=raw.operation?.step,sketch=raw.edit?.sketch??raw.operation?.sketch;
 const ids:unknown[]=[];
 for(const items of [step?.shapes,step?.updates,step?.motion_scripts,sketch?.motion_scripts]){
  if(Array.isArray(items))for(const item of items.slice(0,24))ids.push(item?.id);
 }
 if(Array.isArray(sketch?.keyframes))for(const frame of sketch.keyframes.slice(0,24))if(Array.isArray(frame?.shapes))for(const item of frame.shapes.slice(0,24))ids.push(item?.id);
 return [...new Set(ids.filter((id):id is string=>typeof id==="string"&&/^[a-z0-9_-]{1,80}$/i.test(id)))].slice(0,24);
}
