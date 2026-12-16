import { maxSketchFrames, sketchDocumentSchema, type SketchDocument, type SketchKeyframe, type SketchMotion } from "./design-sketch";
import { linearMotion, motionIntervals } from "./sketch-motion";

export const actionPaces = {
  steady: {label:"匀速",curve:[0,0,1,1]},
  settle: {label:"到终点前减速",curve:[.2,.7,.4,1]},
  smooth: {label:"慢起慢停",curve:[.65,0,.35,1]},
} satisfies Record<string,{label:string;curve:SketchMotion["curve"]}>;
export type ActionPace=keyof typeof actionPaces;
type XY={x:number;y:number};
export type MoveAction={target:XY;seconds:number}&({pace:ActionPace;lift:number}|{feel:SketchMotion});

export function moveActionTarget(shape:{w:number;h:number},target:XY){
  const coordinate=(value:number,size:number)=>Math.min(100-size,Math.max(0,Math.round((value-size/2)*100)/100));
  return {x:coordinate(target.x,shape.w),y:coordinate(target.y,shape.h)};
}

function same(a:unknown,b:unknown){return JSON.stringify(a)===JSON.stringify(b);}
export function authoredMove(doc:SketchDocument,shapeId:string,position:number){
  const intervals=motionIntervals(doc).filter(({start,end,to})=>to.id===shapeId&&
    to.motion?.authored?.start_id===start.id&&start.frame<=position&&end.frame>=position);
  return intervals.find(i=>i.start.frame===position)??intervals.at(-1);
}

// Only rewrite a generated endpoint while it still belongs solely to this action.
// A hand edit or a subsequent beat can make it shared, so never silently move it.
function isExclusive(start:SketchKeyframe,end:SketchKeyframe,shapeId:string){
  const {id:_a,frame:_b,shapes:from,...a}=start;
  const {id:_c,frame:_d,shapes:to,...b}=end;
  if(!same(a,b)||from.length!==to.length)return false;
  return from.every((before,i)=>{
    const {motion:_old,...shape}=before;
    const {motion,...after}=to[i]!;
    return before.id===shapeId ? !!motion?.authored && same(shape,{...after,x:before.x,y:before.y})
      : !motion&&same(shape,after);
  });
}

export function applyMoveAction(doc:SketchDocument,startId:string,shapeId:string,action:MoveAction,newId:string) {
  const start=doc.keyframes.find(frame=>frame.id===startId);
  const shape=start?.shapes.find(shape=>shape.id===shapeId);
  if(!start||!shape||shape.locks.position)throw new Error("请选择有起点且未锁定位置的元素。");
  if(!Number.isFinite(action.seconds)||action.seconds<1/doc.fps||
    !Number.isFinite(action.target.x)||!Number.isFinite(action.target.y))throw new Error("请检查时长和终点。");
  if("pace" in action&&(!Number.isFinite(action.lift)||action.lift<0||action.lift>60||!Object.hasOwn(actionPaces,action.pace)))
    throw new Error("请检查节奏和弧高。");
  const feel:SketchMotion="feel" in action?action.feel:{...linearMotion,curve:actionPaces[action.pace].curve,
    kind:action.lift?"arc":"tween",...(action.lift?{path_lift:action.lift}:{})};
  const at=start.frame+Math.round(action.seconds*doc.fps);
  if(at>=maxSketchFrames)throw new Error("动作超过稿纸可编辑上限。");
  const section=doc.sections?.find(s=>s.id===start.section_id);
  const nextSection=doc.sections?.find(s=>s.start>start.frame);
  if((doc.sections&&!section)||(nextSection&&at>=nextSection.start))throw new Error("动作不能跨进下一段，试试缩短时长。");
  const future=doc.keyframes.filter(f=>f.frame>start.frame&&f.section_id===start.section_id);
  const existing=future[0];
  const managed=existing?.shapes.find(s=>s.id===shapeId)?.motion?.authored;
  const replace=existing&&future.length===1&&managed?.start_id===start.id&&isExclusive(start,existing,shapeId);
  if(existing&&!replace)throw new Error("后面已有其他动作或手动编辑。到该段的最后一个画面再添加，不会覆盖它们。");
  if(!replace&&doc.keyframes.length>=24)throw new Error("稿纸已达到 24 个画面的上限。");
  if(doc.keyframes.some(f=>f.frame===at&&f.id!==(replace?existing.id:null)))throw new Error("动作终点会与已有画面重叠。");
  const {x,y}=moveActionTarget(shape,action.target);
  if(x===shape.x&&y===shape.y&&feel.kind!=="arc")throw new Error("请选一个不同于起点的位置。");
  const sectionEnd=replace ? managed?.section_end : section?.end;
  const motion:SketchMotion={...feel,
    authored:{start_id:start.id,...(sectionEnd?{section_end:sectionEnd}:{})}};
  const end={...start,id:replace?existing.id:newId,frame:at,shapes:start.shapes.map(({motion:_motion,...item})=>
    item.id===shapeId?{...item,x,y,motion}:item)};
  const sections=doc.sections?.map(s=>{
    if(s.id!==section?.id)return s;
    const extendedByAction=replace&&s.end===existing.frame+1;
    return {...s,end:Math.max(at+1,extendedByAction ? sectionEnd??s.end : s.end)};
  });
  const next={...doc,frames:Math.max(doc.frames,at+1),...(sections?{sections}:{}),
    keyframes:[...doc.keyframes.filter(f=>!replace||f.id!==existing.id),end].sort((a,b)=>a.frame-b.frame)};
  if(!sketchDocumentSchema.safeParse(next).success)throw new Error("动作与现有画面冲突，稿纸未修改。");
  return next;
}
