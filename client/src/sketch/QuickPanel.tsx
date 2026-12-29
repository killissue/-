import {linkedPreview} from "../../../shared/sketch-boards";
import {useState,useEffect} from "react";
import type {SketchKeyframe,SketchShape} from "../../../shared/design-sketch";
import {arrangeLayers,arrangements,previewLayers,type LayerOp} from "../../../shared/sketch-batch";

type Props={source:import("../../../shared/design-sketch").SketchDocument;isolated:boolean;isolate:()=>void;frame:SketchKeyframe;ids:string[];preview:(value:SketchKeyframe|null)=>void;
 apply:(shapes:SketchShape[])=>boolean;close:()=>void;mode:string;setMode:(x:string)=>void};
export function QuickPanel({source,isolated,isolate,frame,ids,preview,apply,close,mode,setMode}:Props){
 const [draft,setDraft]=useState<SketchKeyframe|null>(null);
 const [error,report]=useState("");
 useEffect(()=>{setDraft(null);report("")},[source]);
 const selected=(draft??frame).shapes.filter(s=>ids.includes(s.id));
 function update(operations:()=>LayerOp[]){
  try{
   const next=linkedPreview(source,previewLayers(draft??frame,operations()));
   setDraft(next);preview(next);report("");
  }catch(e){report(String(e));}
 }
 function change(key:string,value:string|number){
  update(()=>selected.map(s=>({op:"update",id:s.id,set:{[key]:value}})));
 }
 function reset(){setDraft(null);preview(null);report("")}
 const fields={x:"横向 %",y:"纵向 %",w:"宽 %",h:"高 %",rotation:"角度 °",opacity:"透明度 %",fontSize:"字号 u",letterSpacing:"字距 u"};
 return <aside className="quick-panel" aria-label="批量属性">
  <header><strong>属性 · {ids.length} 层</strong><button type="button" className="app-button" onClick={close}>关闭</button></header>
  <label>拖动吸附<select value={mode} onChange={e=>setMode(e.target.value)}>
    <option value="smart">智能参考线</option><option value="grid">1% 网格</option><option value="off">关闭</option>
  </select></label>
  <button type="button" className="app-button" disabled={!isolated&&!ids.length} onClick={isolate}>{isolated?"显示全部图层":"隔离所选图层"}</button>
  {!selected.length?<p>点选图层，按 Shift 追加选择。Alt 暂停吸附，中键平移，Ctrl + 滚轮缩放。</p>:<>
   <div className="quick-fields">
   {(Object.keys(fields) as (keyof typeof fields)[]).map(k=>{
    if((k==="fontSize"||k==="letterSpacing")&&!selected.every(s=>s.kind==="text"))return null;
    const value=selected.every(s=>s[k]===selected[0]![k])?selected[0]![k]:undefined;
    return <label key={k}>{fields[k]}<input type="number" step="any" aria-label={"批量"+fields[k]} key={String(value)}
      defaultValue={value??""} placeholder="混合 / 自动" onBlur={e=>{
       if(Number.isFinite(e.target.valueAsNumber)&&e.target.valueAsNumber!==value)change(k,e.target.valueAsNumber)
      }} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur()}}/></label>
   })}
   {(["fill","stroke"] as const).map(k=><label key={k}>{k==="fill"?"填充":"描边"}
    <input type="color" value={selected[0]![k]} onChange={e=>change(k,e.target.value)}/></label>)}
   </div>
   <p>u 为画幅宽度的千分之一。数值为绝对值，失焦预览。</p>
   <div className="quick-fields">{Object.entries(arrangements).map(([k,label])=>
    <button type="button" className="app-button" key={k} disabled={ids.length<(k==="dx"||k==="dy"?3:2)}
     onClick={()=>update(()=>arrangeLayers(draft??frame,ids,k as keyof typeof arrangements))}>{label}</button>)}</div>
   {error&&<p role="alert">{error}</p>}
   <footer>{draft&&<small>预览中</small>}<button type="button" className="app-button" onClick={reset}>取消</button>
    <button type="button" className="app-button is-primary" disabled={!draft||!!error}
     onClick={()=>{if(draft&&apply(draft.shapes))reset()}}>应用修改</button></footer>
  </>}
 </aside>
}
