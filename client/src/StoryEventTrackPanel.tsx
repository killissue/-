import {useMemo,useState,useRef} from "react";
import {compileStoryEventTrack,storyEventTrackInputSchema,storyEventTrackSchema} from "../../shared/story-event-track";
import type {DesignView,DesignOperation} from "../../shared/design-space";
import "./story-event-track.css";
import {SemanticPreprocessPanel} from "./SemanticPreprocessPanel";

export default function StoryEventTrackPanel({view,save,busy}:{view:DesignView;save:(op:DesignOperation)=>Promise<DesignView>;busy:boolean}){
 const record=view.state.story_event_track;
 const compiled=useMemo(()=>record?compileStoryEventTrack(record.track):null,[record]);
 const [frame,setFrame]=useState(0),[picked,setPicked]=useState(""),[target,setTarget]=useState(""),[error,setError]=useState("");
 const input=useRef<HTMLInputElement>(null);
 const currFrame=Math.max(0,Math.min(frame,(compiled?.totalFrames??1)-1));
 const selected=record?.track.events.find(e=>e.id===picked);
 async function importTrack(file:File){
  setError("");
  try{
   if(file.size>512*1024)throw Error("事件轨文件超过 512 KiB");
   const parsed=JSON.parse(await file.text());
   const wrapped=parsed?.track?storyEventTrackInputSchema.parse(parsed):storyEventTrackInputSchema.parse({script_version:view.script_version,track:storyEventTrackSchema.parse(parsed)});
   await save({kind:"story_event_track",track:wrapped});
  }catch(e){setError(e instanceof Error?e.message:String(e))}
 }
 async function moveEvent(){
  if(!record||!selected)return;
  setError("");
  try{
   if(!/^\d+$/.test(target))throw Error("请输入整数帧");
   const to=Number(target);
   const track=storyEventTrackSchema.parse({...record.track,events:record.track.events.map(e=>e.id===selected.id?{...e,frame:to}:e).sort((a,b)=>a.frame-b.frame)});
   await save({kind:"story_event_track",track:{script_version:record.script_version,graph_revision:record.graph_revision,track}});
   setFrame(to);setPicked("");setTarget("");
  }catch(e){setError(e instanceof Error?e.message.split("\n")[0]??e.message:String(e))}
 }
 function download(){
  if(!record)return;
  const {script_version,graph_revision,track}=record;
  const url=URL.createObjectURL(new Blob([JSON.stringify({script_version,graph_revision,track},null,2)],{type:"application/json"}));
  const link=document.createElement("a");link.download="story-event-track.json";link.href=url;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 const sample=compiled?.at(currFrame);
 return <section className="story-event-panel">
   <header><div><span className="story-event-kicker">共享制作数据</span><h2>统一剧情事件轨</h2><p>同一份角色、对象状态、动作与切点，供三渲二、纸艺和动态图形读取。</p></div>
   <div className="cds-actions"><button className="app-button" type="button" disabled={busy} onClick={()=>input.current?.click()}>导入事件轨</button>{record&&<button className="app-button" type="button" onClick={download}>导出 JSON</button>}
   <input ref={input} type="file" accept=".json,application/json" hidden aria-label="选择剧情事件轨 JSON" onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value="";if(f)void importTrack(f)}}/></div></header>
   <SemanticPreprocessPanel stage="progression" projectId={view.project_id} graphCurrent={!!view.state.script_relation_graph&&view.state.script_relation_graph.script_version===view.script_version} disabled={busy||!view.script_version}/>
   {error&&<p className="cds-notice" role="alert">{error}</p>}
   {!record||!compiled?<p className="story-event-empty">尚无事件轨。通过 AI 编排或导入含镜头、对象、状态和事件的 JSON；不自动推断剧情或重写原文。</p>:<>
    <div className="story-event-info"><span>修订 r{record.track_revision}</span><span>{record.track.fps} fps</span><span>{compiled.totalFrames} 帧</span><span>{record.track.events.length} 事件</span><strong>{view.story_event_status?.state==="stale"?"待重新核对": "与分镜一致"}</strong></div>
    {view.story_event_status?.state==="stale"&&<p role="alert" className="cds-notice">{view.story_event_status.reason}；请先核对原文案和镜头，再导入新版。</p>}
    <div className="story-event-shots">{record.track.shots.map(s=><span key={s.id} style={{flex:s.frames}} className={s.id===sample?.shot?"selected":""}>{s.label}</span>)}</div>
    <div className="story-event-timeline">{record.track.events.map(e=><button type="button" key={e.id} title={e.label+" · "+e.frame+" 帧"} aria-label={e.label+" "+e.frame+" 帧"} style={{left:(e.frame/compiled.totalFrames)*100+"%"}} className={picked===e.id?"selected":""} onClick={()=>{setPicked(e.id);setTarget(String(e.frame));setFrame(e.frame)}}/>)}</div>
    <label className="story-event-scrub">剧情取样 <input aria-label="剧情取样帧" type="range" min={0} max={compiled.totalFrames-1} value={currFrame} onChange={e=>setFrame(Number(e.target.value))}/><output>F{currFrame} · {(currFrame/record.track.fps).toFixed(2)}s</output></label>
    <div className="story-event-grid"><div><h3>事件顺序</h3><ol className="story-event-list">{record.track.events.map(e=><li key={e.id}><button className={picked===e.id?"selected":""} type="button" onClick={()=>{setPicked(e.id);setFrame(e.frame);setTarget(String(e.frame));}}><time>F{e.frame}</time><span>{e.label}</span></button></li>)}</ol>
    {selected&&<div className="story-event-edit"><label>{selected.label} → 帧 <input type="number" min={0} max={compiled.totalFrames-1} value={target} onChange={e=>setTarget(e.target.value)}/></label><button type="button" className="app-button" onClick={()=>void moveEvent()} disabled={busy||view.story_event_status?.state==="stale"}>保存事件时刻</button><small>前置关系或状态冲突时自动拒绝。不会改写旧执行单。</small></div>}</div>
    <div><h3>F{currFrame} 对象状态</h3><div className="story-event-objects">{record.track.objects.map(o=><article key={o.id}><strong>{o.label}</strong><dl>{record.track.lanes.filter(l=>l.object===o.id).map(l=>{const v=sample?.state[l.id];return <div key={l.id}><dt>{l.label}</dt><dd>{v===null?"无绑定":typeof v==="number"?v.toFixed(2):record.track.objects.find(x=>x.id===v)?.label??String(v)}</dd></div>})}</dl></article>)}</div></div></div>
    <p className="cds-muted">事件轨是可编辑故事约束，不是自动渲染或物理解算。新执行单冻结当前修订；原有成片需通过路线适配器重新输出。</p>
   </>}
 </section>;
}
