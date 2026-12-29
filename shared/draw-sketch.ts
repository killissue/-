import {propagate} from "./sketch-boards";
import {z} from "zod";
import {sketchAspectSchema, sketchLayerRelationsSchema, sketchDraftSchema, type SketchDocument} from "./design-sketch";
import {sketchBaseFrameAt, sketchSectionAt} from "./sketch-playback";
import {layerPair, orderSketchLayers} from "./sketch-layer-relations";
import {sketchWriteShapeSchema,sketchWriteDocumentSchema} from "./sketch-write-validation";
import {bindScripts,motionScriptInputSchema,normalizeMotionScript} from "./sketch-scripts";
type DrawingState={sketches?:z.infer<typeof sketchDraftSchema>[]};

const key=z.string().regex(/^[a-z0-9_-]{1,80}$/i);
const label=z.string().trim().min(1).max(80);
const color=z.string().regex(/^#[a-f0-9]{6}$/i);
const editableShape = z.strictObject(sketchWriteShapeSchema.shape).omit({id:true,kind:true,references:true,locks:true}).partial()
 .refine(changes=>Object.keys(changes).length>0,"请指定要修改的属性");
export const sketchDrawingStepSchema=z.discriminatedUnion("phase",[
 z.strictObject({phase:z.literal("begin"),restart:z.boolean().default(false).describe("明确结束同一草图已有会话并开启新会话，保留已保存元素"),title:label.optional(),aspect:sketchAspectSchema.default("wide"),
   fps:z.number().int().min(1).max(120).default(24),frames:z.number().int().min(2).max(14400).default(120),background:color.default("#101820")}),
 z.strictObject({phase:z.literal("stroke"),step_id:key,label,frame:z.number().int().min(0).max(14399).default(0),
   shapes:z.array(sketchWriteShapeSchema).max(8).default([]),updates:z.array(z.strictObject({id:key,changes:editableShape})).max(8).default([]),background:color.optional(),layer_relations:sketchLayerRelationsSchema.optional(),motion_scripts:z.array(motionScriptInputSchema).max(8).optional().describe("同笔新增或按 ID 更新绑定；锚点为关键帧 ID，如 frame-0；所有目标须在锚点存在；params 为帧，可改用 params_seconds 按草图 fps 换算")})
   .refine(q=>{const ids=[...q.shapes,...q.updates].map(x=>x.id);const touched=new Set([...ids,...(q.layer_relations??[]).flatMap(r=>[r.front,r.behind]),...(q.motion_scripts??[]).flatMap(s=>s.targets)]);return (ids.length>0||!!q.background||q.layer_relations!==undefined||!!q.motion_scripts?.length)&&touched.size<=8&&new Set(ids).size===ids.length;},"一笔至少包含一个改动，最多 8 个元素，ID 不得重复"),
 z.strictObject({phase:z.literal("finish"),label:label.default("作画完成")}),
 z.strictObject({phase:z.literal("stop"),label:label.default("已停止作画")}),
]);
export const sketchDrawingOperation=z.strictObject({kind:z.literal("sketch_draw"),sketch_id:key,session_id:key,step:sketchDrawingStepSchema});
type Operation=z.infer<typeof sketchDrawingOperation>;
export function updateDrawing(state:DrawingState,op:Operation,actor:"ai"|"user",revision:number,stepDigest?:string){
 const drafts=state.sketches??[];
 const current=drafts.find(x=>x.id===op.sketch_id);
 const step=op.step;
 if(actor!=="ai"&&step.phase!=="stop")throw Error("这条动作只能由 AI 作画流程调用");
 if(step.phase==="begin"){
   if(!current&&!step.title)throw Error("新画布需要标题");
   const active=drafts.find(x=>x.live?.status==="drawing");
   if(active&&(!step.restart||active.id!==op.sketch_id||active.live?.session===op.session_id))throw Error("本项目已有 AI 作画，可先停止当前作画；同一草图可用新的 session_id 和 restart:true 重启并保留已保存内容");
   const sketch:SketchDocument=current?.sketch??{
     title:step.title!,aspect:step.aspect,anchor:null,fps:step.fps,frames:step.frames,
     keyframes:[{id:"frame-0",frame:0,background:step.background,lockBackground:false,note:"",shapes:[]}]
   };
   const live={status:"drawing" as const,session:op.session_id,count:0,frame:0,label:"画布已准备",changed:[],steps:[]};
   state.sketches=current?drafts.map(d=>d===current?{...d,revision,live}:d):[...drafts,{id:op.sketch_id,revision,sketch,live}];
   return;
 }
 if(!current?.live||current.live.status!=="drawing")throw Error("没有正在作画的 AI 草图");
 const prior=current.live;
 if(prior.session!==op.session_id)throw Error("作画批次已更换，请重新读取草图");
 if(step.phase==="finish"||step.phase==="stop"){
   current.live={...prior,status:step.phase==="finish"?"completed":"stopped",label:step.label,changed:[]};
 }else{
   if(prior.count>=48)throw Error("作画步数已达到 48，请结束此草图");
   const draft=current.sketch;
   if(step.frame>=draft.frames)throw Error("目标帧超出草图时长");
   const keyframe=draft.keyframes.find(x=>x.frame===step.frame);
   // A stored end frame remains editable even when playback has left its section.
   const section=keyframe?.section_id??sketchSectionAt(draft,step.frame)?.id;
   if(draft.sections&&!section)throw Error("目标帧在独立片段外，请先在画布上建立片段");
   const picture=keyframe??sketchBaseFrameAt(draft,step.frame);
   const existing=picture.shapes;
   if(step.shapes.some(x=>existing.some(y=>y.id===x.id)))throw Error("已有元素须通过 updates 修改，不能替换整个元素");
   if(step.updates.some(x=>!existing.some(y=>y.id===x.id)))throw Error("要修改的元素不在当前帧");
   if(step.background&&picture.lockBackground&&step.background!==picture.background)throw Error("不修改锁定的背景");
   const changes=new Map(step.updates.map(x=>[x.id,x.changes]));
   let shapes=existing.map(x=>{
     const patch=changes.get(x.id);
     if(!patch)return x;
     if((x.locks.position&&["x","y","w","h","rotation","pose","primitive","motion","fontSize","letterSpacing","textAlign"].some(k=>Object.hasOwn(patch,k)))||
        (x.locks.color&&["fill","stroke","border","shadow","opacity","surface","rough","font","fontWeight","cast"].some(k=>Object.hasOwn(patch,k))))throw Error("不修改锁定的属性");
     return {...x,...patch};
   }).concat(step.shapes);
   const previousRelations=picture.layer_relations??[];
   const submitted=step.layer_relations;
   const updatedPairs=new Set(submitted?.map(layerPair));
   const layerRelations=submitted===undefined ? previousRelations : submitted.length ?
     [...previousRelations.filter(item=>!updatedPairs.has(layerPair(item))),...submitted] : [];
   if(layerRelations.length)shapes=orderSketchLayers(shapes,layerRelations,existing);
   const changed=[...new Set([...step.shapes.map(x=>x.id),...step.updates.map(x=>x.id),
     ...(submitted??[]).flatMap(item=>[item.front,item.behind]),...(step.motion_scripts??[]).flatMap(script=>script.targets)])];
   const generatedId="frame-"+step.frame;
   const id=keyframe?.id??(draft.keyframes.some(x=>x.id===generatedId)?crypto.randomUUID():generatedId);
   const frame={id,frame:step.frame,...(section?{section_id:section}:{}),
     background:step.background??picture.background,
     lockBackground:picture.lockBackground,note:keyframe?.note??"",shapes,...(layerRelations.length?{layer_relations:layerRelations}:{})};
   const candidate={...draft,keyframes:[...draft.keyframes.filter(x=>x.frame!==step.frame),frame].sort((a,b)=>a.frame-b.frame)};
   const bound=step.motion_scripts?.length?bindScripts(candidate,step.motion_scripts.map(script=>normalizeMotionScript(script,candidate.fps))):candidate;
   current.sketch=sketchWriteDocumentSchema.parse(propagate(bound,draft));
   current.live={status:"drawing",session:op.session_id,count:prior.count+1,frame:step.frame,label:step.label,changed,steps:[...prior.steps,{id:step.step_id,label:step.label,frame:step.frame,...(stepDigest?{digest:stepDigest}:{})}]};
 }
 current.revision=revision;
}
