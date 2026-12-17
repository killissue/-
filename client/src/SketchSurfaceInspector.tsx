import { useEffect, useId, useRef, useState, type DragEvent, type PointerEvent } from "react";
import { defaultSketchPrimitive, defaultSketchSurface, type SketchPrimitive, type SketchSurface } from "../../shared/design-sketch";
import { sketchShapeDrag } from "../../shared/sketch-selection";

const materials = {
  flat:"平涂", matte:"哑光", metal:"金属", gloss:"亮面",
} satisfies Record<SketchSurface["material"],string>;
const textures = {
  none:"无纹理", paper:"纸纹", grain:"颗粒", brushed:"拉丝", grid:"网格",
} satisfies Record<SketchSurface["texture"],string>;
export const primitiveNames = {
  box:"立方体", sphere:"球体", cylinder:"圆柱体", cone:"圆锥体",
} satisfies Record<SketchPrimitive["kind"],string>;
const primitiveChoices = Object.keys(primitiveNames) as SketchPrimitive["kind"][];
export const primitiveDragType = "application/x-forma-sketch-primitive";
function startPrimitiveDrag(event:DragEvent,kind:SketchPrimitive["kind"]) {
  event.dataTransfer.effectAllowed = "copy";
  event.dataTransfer.setData(sketchShapeDrag,"primitive3d");
  event.dataTransfer.setData(primitiveDragType,kind);
}
export function draggedPrimitive(value:string):SketchPrimitive["kind"]|undefined {
  return primitiveChoices.find(kind=>kind===value);
}
export function PrimitiveIcon({kind="box"}:{kind?:SketchPrimitive["kind"]}) {
  return <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor"
    strokeWidth="1.55" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" focusable="false">
    {kind==="box"?<path d="m12 2.8 8.4 4.6v9.2L12 21.2l-8.4-4.6V7.4Zm0 9.3v9.1M3.6 7.4 12 12l8.4-4.6"/>:
      kind==="sphere"?<><circle cx="12" cy="12" r="8.4"/><ellipse cx="12" cy="12" rx="4" ry="8.4"/><path d="M4.5 10.5c2.5 3 12.5 3 15 0"/></>:
      kind==="cylinder"?<><ellipse cx="12" cy="5.8" rx="7.4" ry="3"/><path d="M4.6 5.8v12.4c0 4 14.8 4 14.8 0V5.8"/></>:
      <><path d="m12 3.2-7.6 15.2m7.6-15.2 7.6 15.2"/><ellipse cx="12" cy="18.4" rx="7.6" ry="3"/></>}
  </svg>;
}
export function PrimitivePalette({id,disabled,add,className=""}:{
  id?:string;disabled:boolean;add:(kind:SketchPrimitive["kind"])=>void;className?:string;
}) {
  return <div id={id} className={`sketch-primitive-palette ${className}`} role="group" aria-label="基础 3D 物体">
    <strong>基础 3D 物体</strong>
    <div className="sketch-primitive-choices">
      {primitiveChoices.map(kind=><button key={kind} type="button" className="app-button"
        disabled={disabled} draggable={!disabled} onClick={()=>add(kind)} onDragStart={event=>startPrimitiveDrag(event,kind)}
        title={`${primitiveNames[kind]} · 点击添加，也可拖入画布`}>
        <PrimitiveIcon kind={kind}/>{primitiveNames[kind]}
      </button>)}
    </div>
  </div>;
}
export function PrimitiveRail({disabled,add}:{disabled:boolean;add:(kind:SketchPrimitive["kind"])=>void}) {
  const [open,setOpen]=useState(false);
  const [dragging,setDragging]=useState(false);
  const entry=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const id=useId();
  useEffect(()=>{
    if(!open)return;
    const outside=(event:Event)=>{if(!entry.current?.contains(event.target as Node))setOpen(false);};
    const escape=(event:globalThis.KeyboardEvent)=>{
      if(event.key!=="Escape"||event.defaultPrevented)return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus({preventScroll:true});
    };
    entry.current?.querySelector<HTMLButtonElement>(".sketch-primitive-choices button")?.focus({preventScroll:true});
    document.addEventListener("pointerdown",outside,true);
    document.addEventListener("focusin",outside,true);
    document.addEventListener("keydown",escape,true);
    return ()=>{
      document.removeEventListener("pointerdown",outside,true);
      document.removeEventListener("focusin",outside,true);
      document.removeEventListener("keydown",escape,true);
    };
  },[open]);
  return <div className="sketch-primitive-entry" ref={entry} data-dragging={dragging||undefined}
    onDragStart={()=>setDragging(true)} onDragEnd={()=>{setDragging(false);setOpen(false);}}>
    <button ref={trigger} type="button" className="app-button sketch-icon-button" aria-label="添加 3D 物体"
      title="添加 3D 物体" aria-expanded={open} aria-controls={open?id:undefined} disabled={disabled}
      onClick={()=>setOpen(value=>!value)}><PrimitiveIcon/></button>
    {open&&<PrimitivePalette id={id} className="sketch-primitive-popover" disabled={disabled}
      add={kind=>{setOpen(false);trigger.current?.focus({preventScroll:true});add(kind);}}/>}
  </div>;
}

function SurfaceRange({label,value,min,max,step,format,change,cancel}:{
  label:string;value:number;min:number;max:number;step:number;format:(value:number)=>string;
  change:(value:number,final:boolean)=>void;cancel:()=>void;
}) {
  const active=useRef<number|null>(null);
  const finish=(event:PointerEvent<HTMLInputElement>,commit:boolean)=>{
    if(active.current!==event.pointerId)return;
    active.current=null;
    if(commit)change(event.currentTarget.valueAsNumber,true);
    else cancel();
  };
  return <label className="sketch-surface-range">
    <span>{label}<output aria-hidden="true">{format(value)}</output></span>
    <input type="range" min={min} max={max} step={step} value={value} aria-label={label}
      aria-valuetext={format(value)} onChange={event=>change(event.currentTarget.valueAsNumber,active.current===null)}
      onPointerDown={event=>{
        if(event.button!==0||!event.isPrimary)return;
        active.current=event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerUp={event=>finish(event,true)} onPointerCancel={event=>finish(event,false)}
      onLostPointerCapture={event=>finish(event,false)}/>
  </label>;
}
const percentText=(n:number)=>`${Math.round(n*100)}%`;
const degreeText=(n:number)=>`${Number(n.toFixed(1))}°`;
const scaleText=(n:number)=>`${Number(n.toFixed(2))}×`;
type AppearanceProps = {
  surface?:SketchSurface;
  primitive?:SketchPrimitive;
  disabled:boolean;
  orientationDisabled:boolean;
  surfaceLocked:boolean;
  positionLocked:boolean;
  changeSurface:(update:Partial<SketchSurface>,final:boolean)=>void;
  changePrimitive:(update:Partial<SketchPrimitive>,final:boolean)=>void;
  cancel:()=>void;
};
export function SketchAppearance({surface=defaultSketchSurface,primitive,disabled,orientationDisabled,surfaceLocked,positionLocked,
  changeSurface,changePrimitive,cancel}:AppearanceProps) {
  return <details className="sketch-appearance" open>
    <summary>材质与纹理</summary>
    <div className="sketch-appearance-content">
      <fieldset className="sketch-surface-fields" disabled={disabled||surfaceLocked} aria-label="表面 · 当前片段内同一元素的所有画面">
        <div className="sketch-surface-choices">
          <label>质感<select value={surface.material} onChange={event=>changeSurface({material:event.currentTarget.value as SketchSurface["material"]},true)}>
            {Object.entries(materials).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>纹理<select value={surface.texture} onChange={event=>changeSurface({texture:event.currentTarget.value as SketchSurface["texture"]},true)}>
            {Object.entries(textures).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>
        {surface.material!=="flat"&&<SurfaceRange label="粗糙度" value={surface.roughness} min={0} max={1} step={.01}
          format={percentText} change={(roughness,final)=>changeSurface({roughness},final)} cancel={cancel}/>}
        {surface.texture!=="none"&&<>
          <SurfaceRange label="纹理强度" value={surface.textureStrength} min={0} max={1} step={.01}
            format={percentText} change={(textureStrength,final)=>changeSurface({textureStrength},final)} cancel={cancel}/>
          <SurfaceRange label="纹理大小" value={surface.textureScale} min={.5} max={3} step={.05}
            format={scaleText} change={(textureScale,final)=>changeSurface({textureScale},final)} cancel={cancel}/>
        </>}
      </fieldset>
      {surfaceLocked&&<small>此元素已锁定颜色与表面。</small>}
      {primitive&&<fieldset className="sketch-surface-fields sketch-orientation" disabled={disabled||orientationDisabled||positionLocked}>
        <legend>3D 姿态 <small>当前画面</small></legend>
        {(["rotationX","rotationY","rotationZ"] as const).map((axis,index)=><SurfaceRange key={axis}
          label={["俯仰","朝向","翻滚"][index]!} value={primitive[axis]} min={-180} max={180} step={1} format={degreeText}
          change={(value,final)=>changePrimitive({[axis]:value},final)} cancel={cancel}/>)}
        <button type="button" className="app-button sketch-reset-orientation"
          disabled={primitive.rotationX===defaultSketchPrimitive.rotationX&&primitive.rotationY===defaultSketchPrimitive.rotationY&&primitive.rotationZ===defaultSketchPrimitive.rotationZ}
          onClick={()=>changePrimitive({rotationX:defaultSketchPrimitive.rotationX,rotationY:defaultSketchPrimitive.rotationY,rotationZ:defaultSketchPrimitive.rotationZ},true)}>
          恢复默认角度
        </button>
      </fieldset>}
      {primitive&&positionLocked&&<small>此元素已锁定位置与姿态。</small>}
    </div>
  </details>;
}
