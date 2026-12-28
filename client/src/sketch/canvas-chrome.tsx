import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import type { SketchDocument, SketchKeyframe, SketchPrimitive, SketchShape } from "../../../shared/design-sketch";
import { sketchShapeDrag } from "../../../shared/sketch-selection";
import { PrimitiveIcon, PrimitivePalette } from "../SketchSurfaceInspector";
import { CollectionForm } from "../CollectionForm";
import type { ShapeCollection } from "../CollectionLibrary";
import { api } from "../api";
import { flatKinds, names } from "./canvas-helpers";

const CollectionLibrary=lazy(()=>import("../CollectionLibrary"));

export function ShapeCollectionForm({frame,selection,projectId,sketchId,doc}: {frame:SketchKeyframe;selection:string[];projectId:number;sketchId:string;doc:SketchDocument}) {
  const [picked,setPicked]=useState(selection);
  const selected=frame.shapes.filter(shape=>picked.includes(shape.id));
  return <CollectionForm initial={{title:(selection.length===1&&frame.shapes.find(shape=>shape.id===selection[0])?.name)||`图形组 · ${doc.title}`.slice(0,120),tags:[],note:""}}
      disabled={!selected.length} save={fields=>api.collectSketchShapes({...fields,project_id:projectId,
        design:{aspect:doc.aspect,sketch_id:sketchId,frame:frame.frame,shapes:selected,...(doc.light?{light:doc.light}:{})}})}>
      <fieldset className="collection-select-shapes"><legend>要收录的元素</legend>
        {frame.shapes.map(shape=><label key={shape.id}>
          <input type="checkbox" checked={picked.includes(shape.id)} onChange={event=>{
            const checked=event.target.checked;
            setPicked(items=>checked?[...items,shape.id]:items.filter(id=>id!==shape.id));
          }}/>{shape.name}
        </label>)}
      </fieldset>
    </CollectionForm>;
}

export function SketchToolIcon({kind}: {kind:SketchShape["kind"]|"box"|"settings"|"undo"|"redo"|"focus"|"pointer"|"layers"|"frames"}) {
  if (kind==="primitive3d") return <PrimitiveIcon/>;
  return <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.65"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {kind==="rect"? <rect x="4" y="6" width="16" height="12" rx="2"/> :
      kind==="ellipse"? <circle cx="12" cy="12" r="7.5"/> :
      kind==="line"? <path d="m5 19 14-14"/> :
      kind==="arrow"? <path d="M4.5 12h14.8m-5.5-5.5 5.5 5.5-5.5 5.5"/> :
      kind==="text"? <path d="M5 8V5h14v3M12 5v14m-3 0h6"/> :
      kind==="figure"? <><circle cx="12" cy="5" r="2"/><path d="m6 11 6-2 6 2m-6-2v5m-4 6 4-6 4 6"/></> :
      kind==="pointer"? <path d="M5 3 19 12l-7 1.5-3 6.5Z"/> :
      kind==="layers"? <><path d="m3 10 9-5 9 5-9 5Z"/><path d="m3 14 9 5 9-5"/></> :
      kind==="frames"? <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 5v14m8-14v14M3 10h5m8 4h5"/></> :
      kind==="box"? <rect x="4" y="4" width="16" height="16" rx="1.2" strokeDasharray="2.25 2.25"/> :
      kind==="settings"? <path d="M4 6h6m4 0h6M4 12h10m4 0h2M4 18h3m4 0h9M12 4v4m4 2v4m-7 2v4"/> :
      kind==="undo"? <path d="M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12h-3"/> :
      kind==="redo"? <path d="m16 4 5 5-5 5m5-5H10a6 6 0 0 0 0 12h3"/> :
      <path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>}
  </svg>;
}
export function CanvasTools({frame,selection,projectId,sketchId,doc,space,add,insert,drag,motion}:{
  frame:SketchKeyframe;selection:string[];projectId:number;sketchId:string;doc:SketchDocument;space:number;
  motion:{only:boolean;disabled:boolean;choose:(id:string)=>void;create:(kind:SketchShape["kind"])=>void};
  add:(kind:SketchShape["kind"],primitive?:SketchPrimitive["kind"])=>void;insert:(item:ShapeCollection)=>void;drag:(item:ShapeCollection|null)=>void;
}){
  const [panel,show]=useState<"insert"|"favorites"|"motion"|null>(null);
  const targetId=selection.length===1?selection[0]:frame.shapes.length===1?frame.shapes[0]?.id:undefined;
  const [saving,setSaving]=useState(selection.length>0);
  const [dragging,setDragging]=useState(false);
  const tools=useRef<HTMLDivElement>(null);
  const id=useId();
  useEffect(()=>{
    if(!panel)return;
    const outside=(event:Event)=>{if(!tools.current?.contains(event.target as Node))show(null)};
    const escape=(event:globalThis.KeyboardEvent)=>{
      if(event.key!=="Escape")return;
      event.preventDefault();event.stopPropagation();
      tools.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.focus({preventScroll:true});
      show(null);
    };
    document.addEventListener("pointerdown",outside,true);
    document.addEventListener("focusin",outside,true);
    document.addEventListener("keydown",escape,true);
    return ()=>{
      document.removeEventListener("pointerdown",outside,true);
      document.removeEventListener("focusin",outside,true);
      document.removeEventListener("keydown",escape,true);
    };
  },[panel]);
  return <div className="sketch-tools sketch-quick" ref={tools} data-dragging={dragging||undefined}
    onDragStart={()=>setDragging(true)} onDragEnd={()=>setDragging(false)}>
    <button type="button" hidden={motion.only} className="app-button" aria-expanded={panel==="insert"} aria-controls={id+"-insert"}
      onClick={()=>show(panel==="insert"?null:"insert")}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="2" width="16" height="16" rx="4"/><path d="M6 10h8m-4-4v8"/></svg>插入元素
    </button>
    <button type="button" className="app-button motion-entry" disabled={motion.disabled}
      aria-expanded={targetId?undefined:panel==="motion"} aria-controls={targetId?undefined:id+"-motion"}
      onClick={()=>{
        if(targetId){show(null);motion.choose(targetId)}
        else show(panel==="motion"?null:"motion");
      }}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 10h16M10 2v16"/></svg>添加运动
    </button>
    {panel==="motion"?<div className="sketch-flyout motion-chooser" role="group" aria-label="选择运动元素" id={id+"-motion"}>
      <strong>{frame.shapes.length?"选择要运动的元素":"先放入一个元素"}</strong>
      {frame.shapes.length?<div className="motion-targets">{frame.shapes.map((item,index)=>
        <button type="button" className="app-button" key={item.id} onClick={()=>{show(null);motion.choose(item.id)}}>
          <SketchToolIcon kind={item.kind}/><span>{item.name}</span><small>图层 {index+1}</small>
        </button>)}</div>:<div className="sketch-palette">
          {flatKinds.map(kind=><button key={kind} type="button" className="app-button"
            disabled={!space} onClick={()=>{show(null);motion.create(kind)}}><SketchToolIcon kind={kind}/>{names[kind]}</button>)}
      </div>}
    </div>:null}
    <button type="button" hidden={motion.only} className="app-button" aria-expanded={panel==="favorites"} aria-controls={id+"-favorites"}
      onClick={()=>show(panel==="favorites"?null:"favorites")}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m10 1.5 2.6 5.4 5.9.9-4.2 4.1 1 5.9-5.3-2.8-5.3 2.8 1-5.9-4.2-4.1 5.9-.9Z"/></svg>收藏
    </button>
    <div className="sketch-flyout sketch-insert-palette" id={id+"-insert"} hidden={panel!=="insert"}>
      <div className="sketch-palette" role="group" aria-label="添加元素">{flatKinds.map(kind=><button key={kind} type="button" className="app-button"
        aria-label={names[kind]} title={names[kind]+" · 点击添加，也可拖入画布"}
        disabled={!space} onClick={()=>add(kind)} draggable={!!space}
        onDragStart={event=>{event.dataTransfer.effectAllowed="copy";event.dataTransfer.setData(sketchShapeDrag,kind);}}>
        <SketchToolIcon kind={kind}/>{names[kind]}</button>)}</div>
      <PrimitivePalette disabled={!space} add={kind=>{show(null);add("primitive3d",kind);}}/>
    </div>
    <div className="sketch-flyout sketch-favorites" id={id+"-favorites"} hidden={panel!=="favorites"} role="group" aria-label="画布收藏">
      <div className="sketch-tools">
        <button type="button" className="app-button" aria-pressed={!saving} onClick={()=>setSaving(false)}>从收藏插入</button>
        <button type="button" className="app-button" aria-pressed={saving} disabled={!frame.shapes.length} onClick={()=>setSaving(true)}>收藏元素</button>
      </div>
      {saving&&frame.shapes.length>0?<ShapeCollectionForm frame={frame} selection={selection} projectId={projectId} sketchId={sketchId} doc={doc}/>:null}
      {!saving&&panel==="favorites"?<Suspense fallback={<p role="status">正在打开收藏…</p>}>
        <CollectionLibrary space={space} insert={insert} drag={drag}/>
      </Suspense>:null}
    </div>
  </div>;
}
