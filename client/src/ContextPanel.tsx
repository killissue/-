import {useRef,useState} from "react";
import "./context-panel.css";
import { apiFetch } from "./control-auth";

type Settings={intent:string;memory:string;preference:string;links:Record<string,string>};
type Hub={revision:number;settings:Settings;pendingCount:number;
 assets:{key:string;title:string;batch?:string;run?:number;at?:string}[];
 brief:{name:string;goal:string;warnings:string[];refs:{key:string;role:string}[]}};
export function ContextPanel({project,run,initial}:{project:number;run?:number;initial:string}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [data,set]=useState<Hub>(),[draft,edit]=useState<Settings>(),[busy,wait]=useState(false);
 const [error,say]=useState(""),[adding,add]=useState(false);
 const dirty=!!draft&&JSON.stringify(data?.settings)!==JSON.stringify(draft);
 async function request(save=false){
  wait(true);say("");
  try{
   const response=await apiFetch("/api/context-hub",{method:"POST",headers:{"Content-Type":"application/json","X-Director-Client":"local"},
     body:JSON.stringify({project,run,stage:initial,action:save?"save":"read",revision:data?.revision,draft:save?draft:undefined})});
   const res=await response.json();
   if(!res.ok)throw Error(res.error||"无法读取上下文");
   set(res.data);edit(res.data.settings);add(false);
   if(save)dialog.current?.close();
  }catch(e){say(String(e))}finally{wait(false)}
 }
 const latest=data?.assets.filter(a=>a.batch&&(!run||a.run===run)).sort((a,b)=>(b.at??"").localeCompare(a.at??""))[0];
 function role(key:string){
   const choice=draft?.links[key];
   if(choice)return choice==="排除"?"":choice;
   return data?.brief.refs.find(r=>r.key===key&& !data.settings.links[key])?.role??"";
 }
 function link(key:string,value:string){
   if(!draft||!key)return;
   edit({...draft,links:{...draft.links,[key]:value}});add(false);
 }
 const available=data?.assets.filter(a=>!role(a.key))??[];
 return <>
  <button className="ctx-launch" onClick={()=>{dialog.current?.showModal();if(!dirty)void request()}}>上下文</button>
  <dialog className="ctx-panel ctx-quick" ref={dialog} aria-label="创作上下文" onKeyDown={e=>e.stopPropagation()}>
   <header><strong>{data?.brief.name??"创作上下文"}</strong><button aria-label="关闭" onClick={()=>dialog.current?.close()}>×</button></header>
   {error&&<p role="alert">{error} <button onClick={()=>void request()}>重新读取</button></p>}
   {busy&&!data&&<small>正在读取…</small>}
   {data&&draft&&<fieldset disabled={busy}>
    <p>{data.brief.goal}</p>
    {latest&&<small>最新交付 · {latest.title}</small>}
    {data.pendingCount>0&&<a href={`/?module=runs&project=${project}${run?"&run="+run:""}`}>查看 {data.pendingCount} 条待处理批注</a>}
    {data.brief.warnings.map(w=><p key={w} role="alert">{w}</p>)}
    <label>{run?"本次要求":"项目要求"}<textarea rows={2} maxLength={1000} placeholder="可留空，例如：保留原画，只调整节奏" value={draft.intent} onChange={e=>edit({...draft,intent:e.target.value})}/></label>
    {data.assets.filter(a=>role(a.key)).map(a=><label key={a.key} className="ctx-row"><span>{a.title}</span>
      <select aria-label={a.title} value={role(a.key)} onChange={e=>link(a.key,e.target.value)}>
        {["主体","风格","节奏","构图"].map(v=><option key={v}>{v}</option>)}<option value="排除">移除</option></select></label>)}
    {available.length>0&&(adding?<select aria-label="添加参考" value="" onChange={e=>link(e.target.value,"主体")}>
     <option value="">选择素材</option>{available.map(a=><option key={a.key} value={a.key}>{a.title}</option>)}</select>:
     <button className="ctx-add" onClick={()=>add(true)}>＋ 添加参考</button>)}
    {dirty&&<div className="ctx-row"><button onClick={()=>edit(data.settings)}>取消修改</button>
     <button className="ctx-primary" onClick={()=>void request(true)}>保存</button></div>}
   </fieldset>}
  </dialog>
 </>
}
