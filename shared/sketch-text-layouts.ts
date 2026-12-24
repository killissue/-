import {z} from "zod";
import {sketchTextLayoutSchema,layoutSketchText} from "./sketch-typography";
import {motionScriptSchema,motionScriptSecondsSchema,normalizeMotionScript,bindScripts,type MotionScript} from "./sketch-scripts";
import {sketchWriteDocumentSchema} from "./sketch-write-validation";
import type {SketchDocument} from "./design-sketch";

const frameId=z.string().regex(/^[a-z0-9_-]{1,80}$/i);
export const sketchTextLayoutsSchema=z.array(z.strictObject({
 frame_id:frameId.describe("要加入文字的已有关键帧 ID"),
 layout:sketchTextLayoutSchema.omit({aspect:true}).describe("文字与区域，由稿纸画幅自动换算；生成普通文字元素"),
 script:z.union([motionScriptSchema.omit({anchor_id:true,targets:true}),motionScriptSecondsSchema.omit({anchor_id:true,targets:true})]).optional().describe("可选原生动作；生成的元素自动按文字顺序绑定"),
})).min(1).max(16);
export type SketchTextLayouts=z.input<typeof sketchTextLayoutsSchema>;

/** Resolve optional declarative layout instructions before committing any data.
 * Layout only appends to existing keyframes and never replaces old shape or
 * script IDs. No partial mutations are visible to the caller on error. */
export function applySketchTextLayouts(doc:SketchDocument,layouts:SketchTextLayouts|undefined):SketchDocument{
 if(layouts===undefined)return doc;
 const parsed=sketchTextLayoutsSchema.parse(layouts);
 const keyframes=doc.keyframes.map(frame=>({...frame,shapes:[...frame.shapes]}));
 const scripts:MotionScript[]=[];
 const ids=new Set(doc.motion_scripts?.map(script=>script.id));
 for(const {frame_id,layout,script} of parsed){
   const frame=keyframes.find(f=>f.id===frame_id);
   if(!frame)throw Error(`文字排版指定关键帧不存在：${frame_id}；当前关键帧：${keyframes.map(f=>f.id).join("、")}`);
   const generated=layoutSketchText({...layout,aspect:doc.aspect});
   const existing=new Set(frame.shapes.map(shape=>shape.id));
   const collision=generated.targets.find(id=>existing.has(id));
   if(collision)throw Error(`文字排版元素 ID 已存在：${collision}；请改用不同 idPrefix`);
   if(frame.shapes.length+generated.shapes.length>256)throw Error(`文字排版后关键帧 ${frame_id} 超过 256 元素`);
   frame.shapes.push(...generated.shapes);
   if(script){
     if(ids.has(script.id))throw Error(`文字排版动作 ID 已存在：${script.id}；请指定新 ID`);
     ids.add(script.id);
     scripts.push(normalizeMotionScript({...script,anchor_id:frame_id,targets:generated.targets},doc.fps));
   }
 }
 const expanded={...doc,keyframes};
 return sketchWriteDocumentSchema.parse(scripts.length?bindScripts(expanded,scripts):expanded);
}
