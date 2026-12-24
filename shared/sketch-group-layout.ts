import {z} from "zod";
import {motionScriptSchema,motionScriptSecondsSchema,normalizeMotionScript,bindScripts,type MotionScript} from "./sketch-scripts";
import {sketchWriteDocumentSchema} from "./sketch-write-validation";
import {placeSketchShapes} from "./sketch-selection";
import {sketchShapeSchema,type SketchShape,type SketchDocument} from "./design-sketch";
/** Move an AI-selected group as one rigid translation, via the existing canvas
 * placement helper. Returns normal independent elements and ordered targets;
 * no scene graph/group renderer or hidden parent transform is introduced. */
export function layoutSketchGroup(shapes:SketchShape[],at:{x:number;y:number}){
 if(!shapes.length)throw Error("先选择要成组操作的元素");
 if(new Set(shapes.map(s=>s.id)).size!==shapes.length)throw Error("组内元素 ID 不得重复");
 if(shapes.some(s=>s.locks.position))throw Error("组内存在位置锁定元素，请先解除该元素锁定");
 const point=z.strictObject({x:z.number().min(0).max(100),y:z.number().min(0).max(100)}).parse(at);
 return {shapes:placeSketchShapes(shapes,point).map(s=>sketchShapeSchema.parse(s)),targets:shapes.map(s=>s.id)};
}

const key=z.string().regex(/^[a-z0-9_-]{1,80}$/i);
export const sketchGroupLayoutsSchema=z.array(z.strictObject({
 frame_id:key,group_id:key,targets:z.array(key).min(2).max(256),
 at:z.strictObject({x:z.number().min(0).max(100),y:z.number().min(0).max(100)}).optional().describe("可选成组平移目标中心，百分比"),
 script:z.union([motionScriptSchema.omit({anchor_id:true,targets:true}),motionScriptSecondsSchema.omit({anchor_id:true,targets:true})]).optional()
})).min(1).max(8);
export type SketchGroupLayouts=z.input<typeof sketchGroupLayoutsSchema>;
/** Existing flat inkGroup already controls UI grouped moves for any element.
 * Use the same storage rather than add hidden node transforms or hierarchy. */
export function applySketchGroupLayouts(doc:SketchDocument,layouts:SketchGroupLayouts|undefined){
 if(!layouts)return doc;
 const keyframes=doc.keyframes.map(f=>({...f,shapes:[...f.shapes]})),scripts:MotionScript[]=[];
 const ids=new Set(doc.motion_scripts?.map(s=>s.id));
 for(const spec of sketchGroupLayoutsSchema.parse(layouts)){
  const frame=keyframes.find(f=>f.id===spec.frame_id);
  if(!frame)throw Error("编组关键帧不存在："+spec.frame_id);
  const selected=spec.targets.map(id=>{const s=frame.shapes.find(x=>x.id===id);if(!s)throw Error("编组目标不在关键帧："+id);return s;});
  if(new Set(spec.targets).size!==spec.targets.length)throw Error("编组目标 ID 不得重复");
  const existingGroups=new Set(selected.flatMap(s=>s.inkGroup?[s.inkGroup]:[]));existingGroups.add(spec.group_id);
  const members=frame.shapes.filter(s=>spec.targets.includes(s.id)||!!s.inkGroup&&existingGroups.has(s.inkGroup));
  if(members.some(s=>s.locks.position||s.locks.order))throw Error("组中有位置或叠放锁定元素，请先确认解锁");
  const changed=spec.at?layoutSketchGroup(members,spec.at).shapes:members;
  const byId=new Map(changed.map(s=>[s.id,{...s,inkGroup:spec.group_id}]));
  frame.shapes=frame.shapes.map(s=>byId.get(s.id)??s);
  if(spec.script){
   if(ids.has(spec.script.id))throw Error("编组动作 ID 已存在："+spec.script.id);
   ids.add(spec.script.id);
   scripts.push(normalizeMotionScript({...spec.script,anchor_id:frame.id,targets:members.map(s=>s.id)},doc.fps));
  }
 }
 const next={...doc,keyframes};return sketchWriteDocumentSchema.parse(scripts.length?bindScripts(next,scripts):next);
}
