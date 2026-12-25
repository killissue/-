/// <reference types="vite/client" />
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type ApiResponse } from "../api";
import { shotFiles } from "../../../shared/shot-files.mjs";
import { around, type LiveScene } from "../../../shared/live-preview";
import type { Scene } from "../../../shared/review-timeline";
import { ShotHistory, VerifyChoice } from "./ShotHistory";
import { Canvas } from "./Canvas";
import { PairPlayer,RangeEditor } from "./Player";
import { Sampler } from "./sampler";
import "./live-preview.css";

type Details=ApiResponse<typeof api,"listShotControls">;
type Preview=NonNullable<ApiResponse<typeof api,"planShotChange">["preview"]>;
const sources=import.meta.glob<string>([
  "./scenes/*.live.ts","./scenes/shelter-art.js",
  "./sampler.ts","../../../shared/shot-scenes.ts","../../../shared/wind-title-controls.ts","../../../shared/live-preview.ts",
  "../../../shared/sketch-wind.ts","../../../shared/sketch-scripts.ts","../../../shared/wind-title-shot.ts",
  "../../../library/guides/design-assets/wind-title/canvas.json"
],{query:"?raw",import:"default"});

const factories=import.meta.glob<{default:(title?:string)=>LiveScene<unknown>}>("./scenes/*.live.ts");

async function open(preview:Preview) {
  if(!document.createElement("canvas").getContext("2d"))throw Error("浏览器不支持 Canvas 2D");
  const files=await Promise.all(shotFiles(preview.scene).map(path=>{
    const key=path.startsWith("client/src/live/")?path.replace("client/src/live/","./"):"../../../"+path;
    if(!sources[key])throw Error("缺少已登记场景源码 "+path);
    return sources[key]!();
  }));
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(files)));
  if(Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("")!==preview.source_hash)
    throw Error("当前界面与执行单源码不同，请重新构建后刷新");
  function pair<T>(create:()=>LiveScene<T>) {
    return {left:new Sampler(create()),right:new Sampler(create())};
  }
  const load=factories["./scenes/"+preview.scene+".live.ts"];
  if(!load)throw Error("当前界面没有已登记绘制适配器");
  const {default:create}=await load();
  return pair(()=>create(preview.title));
}

type Editing={details:Details;refresh:()=>void};
function Compare({preview,fps,initial,label,details,refresh}:Editing&{preview:Preview;fps:number;initial:number;label:string}) {
  const [session,setSession]=useState<Awaited<ReturnType<typeof open>>>();
  const [error,setError]=useState("");
  const [index,choose]=useState(0);
  useEffect(()=>{
    let active=true;
    let current:Awaited<ReturnType<typeof open>>|undefined;
    const release=(s:Awaited<ReturnType<typeof open>>)=>{s.left.dispose();s.right.dispose();};
    void open(preview).then(s=>{
      if(!active)return release(s);
      current=s;setSession(s);
    }).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;if(current)release(current);};
  },[preview]);
  if(error)return <p role="alert">{error}</p>;
  if(!session)return <p role="status">核对绘制版本…</p>;
  const value=preview.trials[index]!;
  return <>
    <div className="lp-row">{preview.trials.map((v,i)=><button type="button" key={i}
      aria-pressed={index===i} onClick={()=>choose(i)}>候选 {i+1} · {v[label]}</button>)}</div>
    <PairPlayer span={preview} fps={fps} initial={initial}
      display={{a:"基准 "+preview.base[label],b:"候选 "+value[label],draw:frame=><>
        <Canvas label="试改基准" sampler={session.left} frame={frame} values={preview.base}/>
        <Canvas label="试改候选" sampler={session.right} frame={frame} values={value}/>
      </>}}/>
    {details.can_adopt&&<VerifyChoice key={index} preview={preview} details={details} index={index} label={label} refresh={refresh}/>}
  </>;
}

const names:Record<string,string>={glass:"玻璃罩",actor:"人物",dust:"扬尘",camera:"镜头",threads:"棉线",fabric:"布料",glyphs:"标题字形",shadow:"标题投影",background:"背景"};
function Trial({details,control,refresh}:Editing&{control:Details["controls"][number]}) {
  const {min,max,step,key,value,from=0}=control;
  const options=[...new Set([.15,.35,.75,.95,0,1].map(f=>Number((min+step*Math.round(f*(max-min)/step)).toFixed(8))))]
    .filter(n=>n!==value&&n<=max).slice(0,3);
  const [draft,edit]=useState(options.map(String));
  const [result,setResult]=useState<Preview>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const others=details.scene_objects!.filter(id=>!control.affects.includes(id));
  const fps=details.fps!,initial=Math.min(details.scene_span![1]-1,from+Math.ceil(fps*.16));
  const [span,setSpan]=useState(()=>around(initial,details.scene_span![1],fps));
  const {start,end}=span;
  async function prepare() {
    setBusy(true);setError("");setResult(undefined);
    try {
      if(draft.some(s=>!s.trim()))throw Error("请填写候选值");
      const plan=await api.planShotChange({run_id:details.run_id,scene_id:details.scene_id,
        object_id:control.object_id,control:key,expected_revision:details.revision!,timebase:"scene",
        fps,span:[start,end],variants:draft.map(Number),preserve:others,intent:"只试调"+control.label,target:"canvas"});
      if(!plan.preview)throw Error(plan.next);
      setResult(plan.preview);
    } catch(e) {setError((e as Error).message);}
    finally {setBusy(false);}
  }
  return <>
    <p>全片 F{details.global_span![0]+start}–{details.global_span![0]+end-1} · 基准 {value} {control.unit} · 允许 {min}–{max}，步长 {step}</p>
    <fieldset disabled={busy} className="lp-row">
      {draft.map((v,i)=><label key={i}>候选 {i+1} <input type="number" value={v} min={min} max={max} step={step}
        onChange={e=>{const next=[...draft];next[i]=e.target.value;edit(next);setResult(undefined);setError("");}}/></label>)}
      <button type="button" className="lp-action" onClick={()=>void prepare()}>{busy?"核对中…":"生成对照"}</button>
    </fieldset>
    {details.scene_span![1]>end-start&&<details><summary>调整试演区间</summary>
      <fieldset disabled={busy}>
        <RangeEditor span={span} fps={fps} total={details.scene_span![1]} change={next=>{setSpan(next);setResult(undefined);setError("");}}/>
      </fieldset>
    </details>}
    {(start>from||end<(control.until??details.scene_span![1]))&&<p role="status">试演仅覆盖部分影响帧；采用会更新整个镜头参数，正式交付前须核对未试演区间。</p>}
    <p>只改 {names[control.object_id]} · 保留 {others.map(id=>names[id]??id).join("、")} · 未采用的试调可直接关闭</p>
    {error&&<p role="alert">{error}</p>}
    {result&&<Compare details={details} refresh={refresh} preview={result} fps={fps} initial={initial} label={key}/>}
  </>;
}

function Controls({details,refresh}:Editing) {
  const [choice,setChoice]=useState(0);
  const c=details.controls[choice];
  if(details.status!=="bound"||!c)return <><p role="status">{details.reason}。{details.next}</p>
    {details.status!=="disabled"&&<ShotHistory details={details} refresh={refresh}/>}</>;
  return <>
    <div className="lp-row">
      <select aria-label="对象与参数" value={choice} onChange={e=>setChoice(Number(e.target.value))}>
        {details.controls.map((v,i)=><option value={i} key={v.key}>{names[v.object_id]} · {v.label}</option>)}
      </select>
      {details.title&&<span>冻结标题：{details.title}</span>}
      <span>{details.sequence?"当前修订 "+details.sequence:"冻结原版"} · {details.revision?.slice(0,8)}</span>
    </div>
    <ShotHistory details={details} refresh={refresh}/>
    <Trial refresh={refresh} key={c.key} details={details} control={c}/>
  </>;
}

export default function ShotPreview({runId,shots,frame,close}:{runId:number;shots:Scene[];frame:number;close:()=>void}) {
  const [id,select]=useState((shots.find(s=>s.start<=frame&&s.start+s.dur>frame)??shots[0]!).id);
  const {data,error,refetch}=useQuery({queryKey:["shot-controls",runId,id],staleTime:0,retry:false,
    queryFn:()=>api.listShotControls({run_id:runId,scene_id:id})});
  return <section aria-label="试改镜头对象" className="review-viewer-column lp-dialog"
    onKeyDown={e=>{e.stopPropagation();if(e.key==="Escape")close();}}>
    <div className="lp-stack">
      <header className="lp-row"><strong>试改镜头对象</strong>
        <select aria-label="已绑定镜头" value={id} onChange={e=>select(e.target.value)}>
          {shots.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}
        </select>
        <button type="button" autoFocus onClick={close}>返回预览</button>
      </header>
      {error?<p role="alert">{error.message}</p>:data?<StableControls key={id} data={data} read={()=>refetch()}/>:<p>读取镜头参数…</p>}
    </div>
  </section>;
}

// Keep the user's in-progress comparison pinned when another tab writes.
function StableControls({data,read}:{data:Details;read:()=>Promise<{data?:Details}>}){
  const [base,pin]=useState(data);
  const refresh=()=>void read().then(result=>{if(result.data)pin(result.data);});
  return <>
    {base.revision!==data.revision&&<p role="alert">镜头版本已变化，当前试调保持原基准。
      <button type="button" onClick={refresh}>载入新版本</button></p>}
    <Controls key={base.revision} details={base} refresh={refresh}/>
  </>;
}
