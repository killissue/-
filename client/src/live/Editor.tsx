/// <reference types="vite/client" />
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { around, checkSpan, checkedValues, defaults, type LiveScene, type PreviewCommand, type PreviewRevision,
  type Receipt, type Span, type Values } from "../../../shared/live-preview";
import { PairPlayer, RangeEditor } from "./Player";
import { Sampler } from "./sampler";

type Factory=()=>LiveScene<unknown>;
const scenes=import.meta.glob<{default:Factory}>("./scenes/*.live.ts");
const sources=import.meta.glob<string>("./scenes/*.live.ts",{query:"?raw",import:"default"});
export const sceneNames=Object.keys(scenes).map(s=>s.slice("./scenes/".length,-".live.ts".length))
  .filter(name=>/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name));

async function version(input:PreviewCommand):Promise<PreviewRevision> {
  const r=await fetch("/api/live-preview",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(input),signal:AbortSignal.timeout(15000)});
  const result=await r.json();
  if(!r.ok||!result.ok) throw new Error(result.error??"读取试演版本失败");
  return result.data;
}

type Session={scene:LiveScene<unknown>; source:string;hash:string;previous:PreviewRevision;
  left:Sampler<unknown>;right:Sampler<unknown>};
type Target={runId:number;name:string};
async function open({runId,name}:Target):Promise<Session> {
  const path="./scenes/"+name+".live.ts";
  const [{default:create},source,previous]=await Promise.all([
    scenes[path]!(),sources[path]!(),version({action:"read",run_id:runId,scene:name})]);
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(source));
  const hash=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
  const scene=create();
  defaults(scene);
  return {scene,source,hash,previous,left:new Sampler(scene),right:new Sampler(create())};
}

function Canvas({sampler,frame,values,label}:{sampler:Sampler<unknown>;frame:number;values:Values;label:string}) {
  const node=useRef<HTMLCanvasElement>(null);
  const [error,setError]=useState("");
  useLayoutEffect(()=>{
    const out=node.current!;
    const ctx=out.getContext("2d")!;
    ctx.clearRect(0,0,out.width,out.height);
    try {
      sampler.update(values);
      ctx.drawImage(sampler.at(frame),0,0);
      out.dataset.frame=String(frame);
      out.dataset.draws=String(sampler.stats.draws);
      out.dataset.hits=String(sampler.stats.hits);
      setError("");
    } catch(e) {delete out.dataset.frame;setError((e as Error).message);}
  },[frame,sampler,values]);
  return <figure><canvas ref={node} aria-label={label} width={sampler.width} height={sampler.height}/>
    {error&&<span role="alert">{error}</span>}</figure>;
}

function download(name:string,receipt:Receipt) {
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)],{type:"application/json"}));
  a.download=name+".json";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

function Workbench({runId,name,session}:{session:Session}&Target) {
  const {scene,left,right,source,hash,previous}=session;
  const {frames,fps}=scene;
  const start=scene.focus??0;
  const compatible=(r:Receipt)=>r.hash===hash&&r.fps===fps&&r.frames===frames;
  const old=previous.receipt;
  function usable(r:Receipt) {
    if(!compatible(r)) return false;
    try {
      checkSpan(r,frames,fps);
      checkedValues(scene,r.base);
      checkedValues(scene,r.values);
      return true;
    } catch { return false; }
  }
  const same=old&&usable(old);
  const [span,setSpan]=useState<Span>(same?{start:old.start,end:old.end}:around(start,frames,fps));
  const [base,pin]=useState<Values>(same?checkedValues(scene,old.base):defaults(scene));
  const [draft,edit]=useState<Values>(same?checkedValues(scene,old.values):defaults(scene));
  const [latest,setLatest]=useState(previous.latest);
  const remote=useQuery({queryKey:["live-preview",runId,name],initialData:previous,refetchOnMount:"always",
    queryFn:()=>version({action:"read",run_id:runId,scene:name})});
  const incoming=remote.data.latest>latest?remote.data:null;
  const [message,notify]=useState(old&&!same?"试演记录与场景不匹配，已使用默认值。仍可导出旧版。":same?"已恢复试演 v"+previous.revision:"");
  const [busy,setBusy]=useState(false);
  const [selected,select]=useState(previous.latest);
  const [error,setError]=useState("");
  const [trial,setTrial]=useState<{values:Values;label:string}[]>([]);
  const [key,choose]=useState(scene.controls[0]?.key??"");
  function trials() {
    const c=scene.controls.find(x=>x.key===key)!;
    const n=Math.floor((c.max-c.min)/c.step+1e-6);
    const options=Array.from(new Set([.25,.5,.75].map(v=>Number((c.min+c.step*Math.round(n*v)).toFixed(8)))));
    setTrial(options.map(value=>({values:checkedValues(scene,{...draft,[key]:value}),label:c.label+" "+value})));
  }
  function load(revision:number,receipt:Receipt) {
    if(!usable(receipt)) throw new Error("场景源码、时钟或参数不匹配，请导出原版后复测");
    const a=checkedValues(scene,receipt.base),b=checkedValues(scene,receipt.values);
    pin(a);edit(b);setTrial([]);setSpan({start:receipt.start,end:receipt.end});notify("已载入 v"+revision);
  }
  async function perform(action:"save"|"restore"|"export") {
    setBusy(true);setError("");notify("");
    try {
      if(action==="save") {
        const receipt={source,hash,assets:scene.assets??[],environment:navigator.userAgent,
          fps,frames,start:span.start,end:span.end,base,values:draft};
        const saved=await version({action:"save",run_id:runId,scene:name,expected:latest,receipt});
        setLatest(saved.latest);select(saved.revision);notify("已另存试演 v"+saved.revision+"，未修改交付批次。");
      } else {
        const {receipt,revision}=await version({action:"read",run_id:runId,scene:name,revision:selected});
        if(!receipt) throw new Error("找不到试演记录");
        if(action==="export") return download(name+"-v"+revision,receipt);
        load(revision,receipt);
      }
    } catch(e) {setError((e as Error).message);}
    finally {setBusy(false);}
  }
  return <>
    <div className="lp-row"><strong>{scene.title}</strong><span>{frames} 帧 · {fps} fps · 源码 {hash.slice(0,8)}</span></div>
    {incoming?.receipt&&!busy&&<div className="lp-row">
      <span role="status">有新试演 v{incoming.latest}，载入将替换当前试调。</span>
      <button type="button" onClick={()=>{
        try {load(incoming.latest,incoming.receipt!);select(incoming.latest);setLatest(incoming.latest);setError("");}
        catch(e) {setError((e as Error).message);}
      }}>载入新试演</button>
    </div>}
    <RangeEditor key={"range-"+span.start+"-"+span.end} span={span} fps={fps} total={frames} change={setSpan}/>
    <PairPlayer key={"player-"+span.start+"-"+span.end} span={span} fps={fps} initial={start}
      display={{a:"锁定基准",b:"当前试调",draw:t=><>
        <Canvas label="试演基准" sampler={left} frame={t} values={base}/>
        <Canvas label="试演当前" sampler={right} frame={t} values={draft}/>
      </>}}/>
    <fieldset disabled={busy} className="lp-stack">
      <div className="lp-controls">
        {scene.controls.map(c=><label key={c.key}>{c.label}
          <input type="range" min={c.min} max={c.max} step={c.step} value={draft[c.key]} aria-label={c.label}
            onChange={e=>{edit({...draft,[c.key]:e.target.valueAsNumber});setTrial([]);notify("");}}/>
          <output>{base[c.key]} → {draft[c.key]}</output>
        </label>)}
      </div>
      {scene.controls.length>0&&<div className="lp-row">
        <select aria-label="试验参数" value={key} onChange={e=>{choose(e.target.value);setTrial([]);}}>
          {scene.controls.map(c=><option value={c.key} key={c.key}>{c.label}</option>)}
        </select>
        <button type="button" onClick={trials}>生成候选</button>
        {trial.map(t=><button type="button" key={t.label} aria-pressed={t.values===draft} onClick={()=>{edit(t.values);notify("");}}>{t.label}</button>)}
      </div>}
      <div className="lp-row">
        <button type="button" onClick={()=>{pin(draft);notify("已将当前参数固定到左侧");}}>当前设为基准</button>
        <button type="button" onClick={()=>{edit(base);setTrial([]);notify("已恢复左侧参数");}}>恢复基准</button>
        <button type="button" className="lp-action" onClick={()=>void perform("save")}>另存试演</button>
        {latest>0&&<>
          <select value={selected} aria-label="试演历史" onChange={e=>select(Number(e.target.value))}>
            {Array.from({length:latest},(_,i)=><option key={i} value={latest-i}>v{latest-i}</option>)}
          </select>
          <button type="button" onClick={()=>void perform("restore")}>载入版本</button>
          <button type="button" onClick={()=>void perform("export")}>导出源码与参数</button>
        </>}
      </div>
    </fieldset>
    {message&&<span role="status">{message}</span>}
    {error&&<span role="alert">{error}</span>}
  </>;
}

export function Editor({name,runId}:Target) {
  const [session,setSession]=useState<Session|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    let active=true, current:Session|undefined;
    const release=(value:Session)=>{value.left.dispose();value.right.dispose();};
    void open({name,runId}).then(value=>{
      if(!active) return release(value);
      current=value;setSession(value);
    }).catch(e=>{if(active) setError(e.message);});
    return ()=>{active=false;if(current)release(current);};
  },[runId,name]);
  if(error) return <span role="alert">{error}</span>;
  return session?<Workbench session={session} runId={runId} name={name}/>:<p role="status">载入场景…</p>;
}
