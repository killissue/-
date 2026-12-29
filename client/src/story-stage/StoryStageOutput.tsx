import {useEffect,useRef,useState} from "react";
import {storyRasterResolutions,storyRasterSizes,storyExportMaxFrames} from "../../../shared/story-export-profile.mjs";
import { apiFetch } from "../control-auth";

type RenderMode="raster"|"pathtrace";
type Resolution=typeof storyRasterResolutions[number];
type ExportJob={id:string;render_mode?:RenderMode;warnings?:string[];state:"working"|"ready"|"failed"|"cancelled";progress:number;revision:number;width:number;height:number;fps:number;frames:number;duration_seconds:number;authored_duration_seconds:number;bytes?:number;error?:string};
type JobRequest={op:"start";project_id:number;expected_revision:number;fps:12|24|30;render_mode:RenderMode;resolution?:Resolution}|{op:"status"|"cancel";id:string};
async function request(body:JobRequest,signal?:AbortSignal):Promise<ExportJob>{
 const r=await apiFetch("/api/story-stage-export",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal});
 const j=await r.json() as {ok:boolean;data?:ExportJob;error?:string};
 if(!r.ok||!j.ok||!j.data)throw Error(j.error||"影棚导出请求失败");
 return j.data;
}
export default function StoryStageOutput({projectId,revision,dirty,blocked,duration,onTrace,hasAudio=false,rasterOnly=false}:{projectId:number;revision:number;dirty:boolean;blocked:boolean;duration:number;onTrace:(denoise:boolean)=>Promise<string>;hasAudio?:boolean;rasterOnly?:boolean}){
 const [job,setJob]=useState<ExportJob|null>(null),[fps,setFps]=useState<12|24|30>(24);
 const [mode,setMode]=useState<RenderMode>("raster"),[denoise,setDenoise]=useState(true),[resolution,setResolution]=useState<Resolution>("540p");
 const dims=storyRasterSizes[resolution],maxDuration=storyExportMaxFrames(dims.width,dims.height)/fps;
 const overBudget=mode==="pathtrace"?duration>2:duration>Math.min(120,maxDuration);
 const [busy,setBusy]=useState(false),[tracing,setTracing]=useState(false),[error,setError]=useState(""),[traceNote,setTraceNote]=useState("");
 const scope=useRef(0);
 useEffect(()=>{if(rasterOnly&&mode==="pathtrace")setMode("raster");},[rasterOnly,mode]);
 useEffect(()=>{
  const seq=++scope.current;setJob(null);setError("");setTraceNote("");setBusy(false);setTracing(false);
  // A locally initiated job can be resumed after closing the shadow panel.
  let id:string|null=null;try{id=sessionStorage.getItem("forma.story-stage.export."+projectId);}catch{}
  if(id){request({op:"status",id}).then(j=>{if(scope.current===seq)setJob(j);}).catch(()=>{});}
  return ()=>{scope.current++;};
 },[projectId]);
 useEffect(()=>{
  if(job?.state!=="working")return;
  const ctr=new AbortController();
  let timer:number|undefined;
  const tick=async()=>{
   try{const next=await request({op:"status",id:job.id},ctr.signal);if(ctr.signal.aborted)return;setJob(next);setError("");if(next.state==="working")timer=window.setTimeout(tick,1000);}
   catch(e){if(ctr.signal.aborted)return;setError(String(e));timer=window.setTimeout(tick,2500);}
  };
  timer=window.setTimeout(tick,700);
  return ()=>{ctr.abort();if(timer!==undefined)window.clearTimeout(timer);};
 },[job?.id,job?.state]);
 async function start(){
  if(dirty||!revision||busy||blocked||overBudget||(mode==="pathtrace"&&rasterOnly))return;
  const seq=scope.current;setBusy(true);setError("");
  try{const next=await request({op:"start",project_id:projectId,expected_revision:revision,fps:mode==="pathtrace"?12:fps,render_mode:mode,...(mode==="raster"&&{resolution})});if(scope.current!==seq)return;setJob(next);try{sessionStorage.setItem("forma.story-stage.export."+projectId,next.id);}catch{}}
  catch(e){if(scope.current===seq)setError(String(e));}
  finally{if(scope.current===seq)setBusy(false);}
 }
 async function cancel(){
  if(!job||job.state!=="working")return;const seq=scope.current;setBusy(true);
  try{const next=await request({op:"cancel",id:job.id});if(scope.current===seq)setJob(next);}
  catch(e){if(scope.current===seq)setError(String(e));}finally{if(scope.current===seq)setBusy(false);}
 }
 async function trace(){
  const seq=scope.current;setTracing(true);setTraceNote("");setError("");
  // Allow the progress note to paint before the bounded CPU render.
  await new Promise<void>(resolve=>window.setTimeout(resolve,40));
  try{const note=await onTrace(denoise);if(seq===scope.current)setTraceNote(note);}
  catch(e){if(seq===scope.current)setError(String(e));}
  finally{if(seq===scope.current)setTracing(false);}
 }
 const working=job?.state==="working";
 const pathBlocked=rasterOnly;
 return <details className="story-output-tools">
  <summary>渲染与导出</summary>
  <p className="story-hint">原三维编辑器不变。按当前机位追踪单帧，或按已保存版本导出全片。光栅导出固定精细档，不受预览画质影响。</p>
  {rasterOnly&&<p className="story-hint" role="status">V7 后期与空间影响场仅支持原生光栅，路径追踪不可用。</p>}
  <button type="button" className="app-button" disabled={blocked||tracing||pathBlocked} onClick={()=>void trace()}>{tracing?"路径追踪中…":"路径追踪静帧 · 320×180"}</button>
  <label className="story-plain"><span>几何引导降噪</span><input type="checkbox" aria-label="路径追踪静帧降噪" checked={denoise} disabled={tracing||blocked||pathBlocked} onChange={e=>setDenoise(e.target.checked)}/></label>
  {traceNote&&<p role="status" className="story-hint">{traceNote}</p>}
  <label className="story-plain">视频渲染模式<select aria-label="视频渲染模式" value={mode} disabled={working||busy} onChange={e=>setMode(e.target.value as RenderMode)}>
   <option value="raster">实时渲染 · 540p / 720p / 1080p</option>
   <option value="pathtrace" disabled={pathBlocked}>路径追踪试片 · 320×180</option>
  </select></label>
  <label className="story-plain">视频分辨率<select aria-label="影棚视频分辨率" value={mode==="pathtrace"?"trace":resolution} disabled={working||busy||mode==="pathtrace"} onChange={e=>setResolution(e.target.value as Resolution)}>
   {mode==="pathtrace"?<option value="trace">320×180（固定光追试片）</option>:storyRasterResolutions.map(r=><option key={r} value={r}>{r} · {storyRasterSizes[r].width}×{storyRasterSizes[r].height}</option>)}
  </select></label>
  <label className="story-plain">视频帧率<select aria-label="影棚视频帧率" value={mode==="pathtrace"?12:fps} disabled={working||busy||mode==="pathtrace"} onChange={e=>setFps(Number(e.target.value) as 12|24|30)}>
   <option value={12}>12 fps</option><option value={24}>24 fps</option><option value={30}>30 fps</option>
  </select></label>
  <button type="button" className="app-button" disabled={blocked||dirty||!revision||busy||working||overBudget||(mode==="pathtrace"&&pathBlocked)} onClick={()=>void start()}>{hasAudio&&mode==="raster"?"导出影棚 MP4（含环境声）":"导出影棚 MP4（无声）"}</button>
  {mode==="pathtrace"&&<p className="story-hint">光追试片固定 12 fps、4 样本/像素、3 路径段，启用降噪；最长 2 秒。CPU 逐帧生成较慢。{duration>2?"当前场景过长，请缩短或选择实时渲染。":""}{pathBlocked?"当前场景启用了空间场或 V7 光影，请改用光栅导出。":""}</p>}
  {mode==="raster"&&<p className="story-hint">{resolution} / {fps} fps 当前最多 {Math.min(120,maxDuration).toFixed(1)} 秒。{overBudget?"场景超过渲染预算，请降低分辨率、帧率或分段导出。":"直接以选定像素尺寸生成，不放大低清原片。"}</p>}
  {dirty&&<p className="story-hint">先保存场景以冻结版本，再导出。</p>}
  {job&&<div className="story-export-job" aria-live="polite">
   <p>{job.render_mode==="pathtrace"?"光追试片":"实时渲染"} · r{job.revision} · {job.width}×{job.height} · {job.fps} fps · {job.frames} 帧</p>
   {working&&<><progress max={1} value={job.progress}/><span>{Math.round(job.progress*100)}%</span><button type="button" className="app-button" disabled={busy} onClick={()=>void cancel()}>取消导出</button></>}
   {job.state==="ready"&&<a className="app-button" href={"/api/story-stage-export/"+encodeURIComponent(job.id)+".mp4"} download>下载 MP4 · r{job.revision}</a>}
   {job.warnings?.length? <p className="story-hint">{job.warnings.join("；")}</p>:null}
   {job.state==="failed"&&<p role="alert">{job.error||"视频未通过验证"}</p>}
   {job.state==="cancelled"&&<p>已取消，无已完成视频。</p>}
  </div>}
  {error&&<p role="alert" className="story-error">{error}</p>}
 </details>;
}
