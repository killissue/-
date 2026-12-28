import {useEffect,useMemo,useRef,useState} from "react";
import {compareSketch,defaults,repair,type Baseline,type Rules} from "../../shared/consistency";
import type {SketchDocument} from "../../shared/design-sketch";
import "./context-panel.css";
import { apiFetch } from "./control-auth";
export function Consistency({project,sketch,revision,doc,base,dirty,commit,locate}:{project:number;sketch:string;revision?:number;doc:SketchDocument;base?:SketchDocument;dirty:boolean;locate:(at:number,id?:string)=>void;commit:(doc:SketchDocument)=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [pin,set]=useState<Baseline|null>(null),[rules,change]=useState<Rules>(defaults);
 const [msg,say]=useState(""),[busy,wait]=useState(false);
 const original=pin?.doc??base;
 const changes=useMemo(()=>original?compareSketch(original,doc,rules):[],[original,doc,rules]);
 const strict=changes.filter(d=>d.level==="严格").length;
 async function load(action:string,signal?:AbortSignal){
   wait(true);say("");
   try{
     const r=await apiFetch("/api/context-hub",{method:"POST",signal,headers:{"Content-Type":"application/json","X-Director-Client":"local"},
       body:JSON.stringify({action,project,sketch,revision,version:pin?.version??0,rules})});
     const result=await r.json();
     if(!result.ok)throw Error(result.error);
     if(signal?.aborted)return;
     set(result.data);change(result.data?.rules??defaults);
     if(action!=="baseline")say("已保存，AI 交接将读取这些规则");
   }catch(e){if(!signal?.aborted)say(String(e))}
   finally{if(!signal?.aborted)wait(false)}
 }
 useEffect(()=>{const a=new AbortController();void load("baseline",a.signal);return ()=>a.abort()},[project,sketch]);
 const changed=JSON.stringify(rules)!==JSON.stringify(pin?.rules??defaults);
 return <>
   <button type="button" className="app-button" style={{color:strict?"#eb824d":undefined}} onClick={()=>dialog.current?.showModal()}>一致性{strict?" · "+strict+" 严格":changes.length?" · "+changes.length:""}</button>
   <dialog ref={dialog} className="ctx-panel consistency-check" aria-label="一致性检查" onKeyDown={e=>e.stopPropagation()}>
    <header><strong>一致性检查</strong><button type="button" onClick={()=>dialog.current?.close()}>关闭</button></header>
    <h3>{doc.title}</h3>
    <small>{pin?"固定基准 V"+pin.revision:base?"临时对照 · 上次保存的稿纸":"请先保存草图，再设置基准"}{dirty?" · 检查中包含未保存修改":""}</small>
    <div className="ctx-row"><button type="button" disabled={busy||dirty||!revision} onClick={()=>{if(!pin||confirm("用当前已保存的稿纸替换基准？"))void load("pin")}}>{pin?"更新基准":"设为基准"}</button>
    <button type="button" disabled={!pin||!changed||busy} onClick={()=>void load("rules")}>保存规则</button></div>
    <small>严格项优先提示，弹性项供复核，自由项忽略。不会阻止保存。固定基准后才写入 AI 交接。</small>
    {(Object.keys(rules) as (keyof Rules)[]).map(k=><label className="ctx-row" key={k}>{k}<select disabled={busy} aria-label={k+"规则"} value={rules[k]} onChange={e=>change({...rules,[k]:e.target.value})}>
      {["严格","弹性","自由"].map(v=><option key={v}>{v}</option>)}</select></label>)}
    <div role="status">{busy?"正在读取…":msg}</div>
    {changed&&<small>当前规则仅供预览，尚未保存。</small>}
    {original&&<h3>严格 {strict} · 弹性 {changes.length-strict}</h3>}
    {original&&!changes.length&&<p>当前检查范围内未发现差异。</p>}
    {[...changes].sort((a,b)=>Number(b.level==="严格")-Number(a.level==="严格")).map((d,i)=><div key={i} className="ctx-row">
      <span><strong style={{color:d.level==="严格"?"#ffb58a":"#b1edca"}}>{d.level} · {d.group}</strong><br/>{d.where}<small>{d.detail}</small></span>
      {d.frame&&original?<div style={{display:"grid",gap:4,flexShrink:0}}><button type="button" onClick={()=>{dialog.current?.close();locate(doc.keyframes.find(f=>f.id===d.frame)!.frame,d.item)}}>定位</button><button style={{flexShrink:0}} type="button" onClick={()=>{try{commit(repair(original,doc,d));say("已局部恢复，可撤销。请保存草图。")}catch{say("无法单独恢复，请先检查尺寸是否越界")}}}>恢复此项</button></div>:null}
    </div>)}
   </dialog>
 </>
}
