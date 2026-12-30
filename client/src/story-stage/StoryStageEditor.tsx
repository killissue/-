import {renderPresets,environmentSoundSamples,type RenderDirection} from "../../../shared/render-direction";
import {createEnvironmentSoundPlayer} from "./environment-sound-player";
import {sampleTracks} from "../../../shared/spatial-field";
import {storybookPersonas,storybookPersonaIds,type StorybookPersonaId} from "../../../shared/storybook-persona";
import {stageActionLabels} from "../../../shared/skeletal-motion/action-library.mjs";
import {useEffect,useRef,useState} from "react";
import {api} from "../api";
import {copyText} from "../app/shared";
import {springDefault,type Spring,applyStoryStageOperations,createDemoStoryStage,createEmptyStoryStage,evaluateStoryStage,storyStageSchema,DEFAULT_STORY_STAGE_ENVIRONMENT,
 type StoryStage,type StoryStageEnvironment,type StoryStageObject,type StoryStageVector,type StoryStageOperation,type StoryStageKind,type StoryStageGesture,type StoryStageModel,storyStageModelSchema} from "../../../shared/story-stage";
import {DEFAULT_MOTION_BPM,MAX_BPM,MIN_BPM,beatGridTicks} from "../../../shared/beat-grid";
import {useDesignResourceCatalog} from "../design-resource-catalog";
import {useLibraryFavorites} from "../library-favorites";
import {favoriteFirst} from "../../../shared/library-ranking.mjs";
import {findDesignResources,resourceInScope,isLocalModelFile,isLocalSoundFile} from "../../../shared/design-resources.mjs";
import {StoryViewport,type StoryViewportHandle} from "./StoryViewport";
import StoryStageOutput from "./StoryStageOutput";
import {ClayDrivePanel} from "./ClayDrivePanel";
import StoryStageAudit from "./StoryStageAudit";
import StoryRigPanel from "./StoryRigPanel";
import StoryFacePanel from "./StoryFacePanel";
import type {StoryRigReport} from "./story-model-rig";
import "./story-stage.css";

const propIcons:Record<StoryStageKind,string>={
 box:"M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10",
 sphere:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M3 10q9 7 18 0M12 2q-9 10 0 20",
 cylinder:"M4 6a8 3.5 0 1 1 16 0 8 3.5 0 1 1-16 0v12a8 3.5 0 0 0 16 0V6",
 cone:"M12 2 3 18a9 3 0 0 0 18 0zM3 18q9-6 18 0",
 actor:"M15 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M4 9l8 2 8-2m-8 2v4l-5 7m5-7 5 7",
 model:"M12 2 2 8l10 6 10-6zM2 12l10 6 10-6M2 16l10 6 10-6",
};
const labels:Record<StoryStageKind,string>={box:"方块",sphere:"球体",cylinder:"圆柱",cone:"圆锥",actor:"演员",model:"三维模型"};
const gestures:Record<StoryStageGesture,string>=stageActionLabels;
const swatches=["#63939e","#c67f54","#8d9b70","#9299bf","#ba8eaa"];
const seconds=(time:number)=>Number(time.toFixed(2));
const display=(time:number)=>time.toFixed(2)+" s";
type Pose={position:StoryStageVector;rotation:StoryStageVector;scale?:StoryStageVector};
type Snapshot={revision:number;stage:StoryStage;dirty:boolean};
function fieldVector(v:StoryStageVector,i:number,value:number){const copy:StoryStageVector=[...v];copy[i]=value;return copy;}
function getDraft(projectId:number):Snapshot|null{
 try{const draft=JSON.parse(sessionStorage.getItem("forma.story-stage."+projectId)??"null");return draft?.dirty===true&&Number.isSafeInteger(draft.revision)&&storyStageSchema.safeParse(draft.stage).success?draft:null;}catch{return null;}
}
function Numeric({label,value,min,max,step=.1,change}:{label:string;value:number;min:number;max:number;step?:number;change:(n:number)=>void}){
 const [draft,setDraft]=useState<string|null>(null);
 return <label className="story-number"><span>{label}</span><input type="number" aria-label={label} value={draft??Number(value.toFixed(2))}
  min={min} max={max} step={step} onFocus={()=>setDraft(String(Number(value.toFixed(2))))} onChange={e=>setDraft(e.target.value)}
  onBlur={e=>{const n=e.currentTarget.valueAsNumber;setDraft(null);if(Number.isFinite(n)&&n!==Number(value.toFixed(2)))change(Math.min(max,Math.max(min,n)));}}
  onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/></label>;
}
function VectorFields({label,value,change,min=-100,minY,max=100,step=.1}:{label:string;value:StoryStageVector;change:(v:StoryStageVector)=>void;min?:number;minY?:number;max?:number;step?:number}){
 return <div className="story-vector">{(["X","Y","Z"] as const).map((axis,i)=><Numeric key={axis} label={label+" "+axis} value={value[i]!}
  min={i===1?minY??min:min} max={max} step={step} change={n=>change(fieldVector(value,i,n))}/>)}</div>;
}
function saveFile(value:unknown){
 const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+"\n"],{type:"application/json"}));
 const a=document.createElement("a");a.href=url;a.download="Forma-剧情场景.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
type DirectorSelection={revision:number;time:number;objectId?:string};
export default function StoryStageEditor({projectId,onDirectorReference}:{projectId:number;onDirectorReference?:(selection:DirectorSelection)=>void}){
 const [snapshot,setSnapshot]=useState<Snapshot|null>(()=>getDraft(projectId));
 const [time,setTime]=useState(0),[play,setPlay]=useState(false),[view,setView]=useState<"editor"|"shot">("editor");

 const [tool,setTool]=useState<"translate"|"rotate"|"scale">("translate");
 const [selected,setSelected]=useState<string|null>(null),[pending,setPending]=useState(false);
 const [rigReports,setRigReports]=useState<Record<string,StoryRigReport>>({});
 const [error,setError]=useState(""),[notice,setNotice]=useState(""),[conflict,setConflict]=useState(false);
 const [history,setHistory]=useState<StoryStage[]>([]);
 const ticket=useRef(0), timing=useRef(0), importInput=useRef<HTMLInputElement>(null),viewportRef=useRef<StoryViewportHandle>(null);
 const [guides,setGuides]=useState(false);
 const [focusMode,setFocusMode]=useState(false);
 const scenePanel=useRef<HTMLElement>(null);
 const inspectorPanel=useRef<HTMLElement>(null);
 function jumpTo(panel:HTMLElement|null) {
  panel?.focus({preventScroll:true});
  panel?.scrollIntoView({block:"start"});
 }
 const monitor=useRef<HTMLDivElement>(null);
 const focusButton=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  const node=monitor.current;
  if(!focusMode || !node)return;
  node.setAttribute("popover","manual");
  node.showPopover();
  focusButton.current?.focus({preventScroll:true});
  function escape(event:KeyboardEvent){
   if(event.key==="Escape"&&!document.querySelector("dialog:modal")){
    event.preventDefault();
    setFocusMode(false);
   }
  }
  document.addEventListener("keydown",escape);
  return ()=>{
   document.removeEventListener("keydown",escape);
   if(node.matches(":popover-open"))node.hidePopover();
   node.removeAttribute("popover");
   focusButton.current?.focus({preventScroll:true});
  };
 },[focusMode]);
 const sceneTools=useRef<HTMLDetailsElement>(null);
 const [modelPicker,setModelPicker]=useState(false),[modelQuery,setModelQuery]=useState(""),[modelLimit,setModelLimit]=useState(8);
 const [soundPicker,setSoundPicker]=useState(false),[soundQuery,setSoundQuery]=useState(""),[soundLimit,setSoundLimit]=useState(8);
 const catalogOpen=modelPicker||soundPicker;
 const modelCatalog=useDesignResourceCatalog(catalogOpen),favorites=useLibraryFavorites(catalogOpen);
 const modelRows=modelPicker?favoriteFirst(findDesignResources((modelCatalog.data?.resources??[]).filter(item=>resourceInScope(item,projectId)),modelQuery,"model"),item=>favorites.resources.has(item.id)):[];
 const soundCatalog=modelCatalog;
 const soundRows=soundPicker?favoriteFirst(findDesignResources((soundCatalog.data?.resources??[]).filter(item=>resourceInScope(item,projectId)),soundQuery,"sound"),item=>favorites.resources.has(item.id)).flatMap(item=>(item.files??[]).filter(f=>isLocalSoundFile(f.ref)).map(f=>({id:item.id,name:item.title,ref:f.ref,pack:item.pack}))):[];

 const stage=snapshot?.stage, at=seconds(time), sample=stage?evaluateStoryStage(stage,time):null;
 const audioPlayer=useRef<ReturnType<typeof createEnvironmentSoundPlayer>|null>(null);
 const [previewQuality,setPreviewQuality]=useState<"draft"|"balanced"|"final"|null>(null);
 const [soundIssues,setSoundIssues]=useState<string[]>([]);
 useEffect(()=>{audioPlayer.current=createEnvironmentSoundPlayer(message=>setError(message));return()=>{audioPlayer.current?.dispose();audioPlayer.current=null}},[projectId]);
 useEffect(()=>{if(stage)void audioPlayer.current?.update(stage,time,play);},[stage,time,play]);
 useEffect(()=>{
  const layers=stage?.environment_audio??[];
  if(!layers.length){setSoundIssues([]);return;}
  let cancelled=false;
  void Promise.all(layers.map(async layer=>{
   try{
    const response=await fetch(layer.asset.ref);if(!response.ok)return layer.id+"：音源缺失或资源包未安装";
    const data=await response.arrayBuffer();
    if(data.byteLength!==layer.asset.bytes)return layer.id+"：音源大小与登记不符";
    const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data))).map(v=>v.toString(16).padStart(2,"0")).join("");
    if(sha256!==layer.asset.sha256)return layer.id+"：音源指纹失效";
    return null;
   }catch{return layer.id+"：音源无法读取";}
  })).then(rows=>{if(!cancelled)setSoundIssues(rows.filter((row):row is string=>!!row));});
  return ()=>{cancelled=true;};
 },[stage?.environment_audio]);
 async function addEnvironmentSound(ref:string,title:string){
  if(!stage||!isLocalSoundFile(ref))return;
  try{
   const response=await fetch(ref);if(!response.ok)throw Error(title+"：音源未安装或资源包缺失");
   const data=await response.arrayBuffer();if(!data.byteLength||data.byteLength>20*1024*1024)throw Error(title+"：音源大小不受支持");
   const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data))).map(v=>v.toString(16).padStart(2,"0")).join("");
   let n=1;while(stage.environment_audio?.some(a=>a.id==="ambience"+n))n++;
   edit([{kind:"set_environment_sound",id:"ambience"+n,changes:{asset:{ref,sha256,bytes:data.byteLength},link:stage.spring?.mode!=="关"&&stage.spring?"master":"constant"}}]);setSoundPicker(false);
  }catch(err){setError(err instanceof Error?err.message:String(err));}
 }
 const active=stage?.objects.find(o=>o.id===selected);
 const pose=sample?.objects.find(o=>o.id===selected);
 const rigidMode=active?.physics?.mode;
 const constrained=!!active?.contact&&time>=active.contact.start&&time<=active.contact.end;
 const poseLocked=!!active?.span||constrained||((rigidMode==="dynamic"||rigidMode==="static")&&at!==0);
 const effectiveTool=tool==="scale"&&active?.kind!=="model"?"translate":tool;
 function seek(target:number){setPlay(false);setTime(target);}
 async function load(replace:boolean){
  const id=++ticket.current;setPending(true);setError("");
  try{
   const value=await api.getStoryStage({project_id:projectId});if(ticket.current!==id)return;
   setSnapshot(old=>!replace&&old?.dirty?old:{...value,dirty:false});
   if(replace){setSelected(null);seek(0);setHistory([]);setConflict(false);setNotice("已读取项目里的最新场景。");}
  }catch(e){if(ticket.current===id)setError(String(e));}
  finally{if(ticket.current===id)setPending(false);}
 }
 useEffect(()=>{void load(false);return ()=>{ticket.current++;};},[projectId]);
 useEffect(()=>{
  const params=new URLSearchParams(window.location.search);
  const start=params.has("start_sec") ? Number(params.get("start_sec")) : NaN;
  if(Number.isFinite(start)&&start>=0){setView("shot");seek(start);}
 },[projectId]);
 useEffect(()=>{
  try{const key="forma.story-stage."+projectId;if(snapshot?.dirty)sessionStorage.setItem(key,JSON.stringify(snapshot));else if(snapshot)sessionStorage.removeItem(key);}catch{/* The current draft remains in memory. */}
 },[snapshot,projectId]);
 useEffect(()=>{
  if(!play||!stage)return;
  const started=performance.now()-timing.current*1000,end=stage.duration;let frame=0;
  function tick(now:number){const next=Math.min(end,(now-started)/1000);setTime(next);if(next<end)frame=requestAnimationFrame(tick);else setPlay(false);}
  frame=requestAnimationFrame(tick);return ()=>cancelAnimationFrame(frame);
 },[play,stage?.duration]);
 function edit(ops:StoryStageOperation[]){
  if(!snapshot||pending||play)return false;
  try{const next=applyStoryStageOperations(snapshot.stage,ops);
   if(JSON.stringify(next)!==JSON.stringify(snapshot.stage)){setHistory(old=>[...old.slice(-19),snapshot.stage]);setSnapshot({...snapshot,stage:next,dirty:true});}
   setError("");setNotice("");return true;
  }catch(e){setError(e instanceof Error?e.message:String(e));return false;}
 }
 function seed(demo:boolean){
  if(!snapshot||pending)return;
  setHistory(old=>[...old.slice(-19),snapshot.stage]);setSnapshot({...snapshot,stage:demo?createDemoStoryStage():createEmptyStoryStage(),dirty:true});
  seek(0);setSelected(demo?"actor":null);setError("");setNotice(demo?"示例已载入，未覆盖已保存场景。":"已创建空白草稿。");
 }
 async function importScene(file?:File){
  if(!file||!snapshot||pending)return;
  setPending(true);setPlay(false);setError("");
  try{
   if(file.size>1_000_000)throw new Error("场景 JSON 不能超过 1 MB。");
   const content:unknown=JSON.parse(await file.text());
   if(!content||typeof content!=="object"||!("format" in content)||content.format!=="forma-story-stage/v1"||!("stage" in content))throw new Error("请选择 Forma 导出的剧情场景 JSON。");
   const next=storyStageSchema.parse(content.stage);
   setHistory(old=>[...old.slice(-19),snapshot.stage]);setSnapshot({...snapshot,stage:next,dirty:true});
   setSelected(null);seek(0);setNotice("已导入为草稿，确认后再保存。");
  }catch(e){setError(e instanceof Error?e.message:String(e));}
  finally{setPending(false);}
 }
 async function save(){
  if(!snapshot?.dirty||pending)return;
  setPlay(false);setPending(true);setError("");
  try{const next=await api.saveStoryStage({project_id:projectId,expected_revision:snapshot.revision,stage:snapshot.stage});
   setSnapshot({...next,dirty:false});setNotice("");setConflict(false);
  }catch(e){const reason=String(e);setError(reason);setConflict(/修订|版本/.test(reason));}
  finally{setPending(false);}
 }
 function add(kind:StoryStageKind,graphic?:StoryStageObject["graphic"]){
  if(!stage||play)return;
  if(kind==="model"){setModelPicker(value=>!value);return;}
  const count=stage.objects.length;
  const object:StoryStageObject={id:kind+"-"+crypto.randomUUID(),name:labels[kind]+" "+(stage.objects.filter(o=>o.kind===kind).length+1),kind,
   color:swatches[count%swatches.length]!,position:[(count%5-2)*.75,0,-Math.floor(count/5)*.7],rotation:[0,0,0],scale:[1,1,1],keys:[]};
  if(graphic){object.graphic=graphic;object.name=graphic.kind==="text"?"文字":"图形";if(graphic.kind==="text")object.scale=[2,1,1];}
  if(kind==="actor")object.gesture="idle";
  if(edit([{kind:"add_object",object}])){setSelected(object.id);setView("editor");}
 }
 function addModel(pin:StoryStageModel,title:string){
  if(!stage||blocked)return;
  const count=stage.objects.length;
  const object:StoryStageObject={id:"model-"+crypto.randomUUID(),name:title.slice(0,100),kind:"model",model:pin,color:"#ffffff",
   position:[(count%5-2)*.75,0,-Math.floor(count/5)*.7],rotation:[0,0,0],scale:[1,1,1],keys:[]};
  if(edit([{kind:"add_object",object}])){setSelected(object.id);setModelPicker(false);setView("editor");setTool("translate");}
 }
 function objectPoint(id:string,change:Partial<Pose & {gesture:StoryStageGesture;cue:string}>={}){
  if(!sample||!stage)return;
  const current=sample.objects.find(o=>o.id===id), base=stage.objects.find(o=>o.id===id);
  if(!current||!base)return;
  if(poseLocked){setError("当前姿态由空间连接、物理或接触约束求得。请先调整连接锚点或解除相应约束。");return;}
  if(at===0&&!base.keys.some(k=>k.time===0)&&change.cue===undefined){
   const {cue:_cue,...direct}=change;
   edit([{kind:"update_object",id,changes:direct}]);return;
  }
  edit([{kind:"set_object_key",id,key:{time:at,position:current.position,rotation:current.rotation,...change}}]);
 }
 function cameraPoint(change:Partial<Pick<StoryStage["camera"],"position"|"target"|"fov">>={}){
  if(!stage||!sample)return;
  if(at===0&&!stage.camera.keys.some(k=>k.time===0)){edit([{kind:"update_camera",changes:change}]);return;}
  edit([{kind:"set_camera_key",key:{time:at,position:sample.camera.position,target:sample.camera.target,fov:sample.camera.fov,...change}}]);
 }
 function walk(){
  if(!active||!pose||!stage)return;
  const end=seconds(at+2);
  if(end>120||active.keys.some(k=>k.time>at&&k.time<=end)){setError("这两秒已有表演点或超出上限。先把播放头移到空白时间。");return;}
  const yaw=pose.rotation[1]*Math.PI/180;
  const destination:StoryStageVector=[pose.position[0]+Math.sin(yaw)*2,pose.position[1],pose.position[2]+Math.cos(yaw)*2];
  if(edit([{kind:"update_scene",changes:{duration:Math.max(end,stage.duration)}},
   {kind:"set_object_key",id:active.id,key:{time:at,position:pose.position,rotation:pose.rotation,gesture:"walk",cue:"开始向前走"}},
   {kind:"set_object_key",id:active.id,key:{time:end,position:destination,rotation:pose.rotation,gesture:"idle",cue:"走到落点，站定"}}]))seek(at);
 }
 function changeEnvironment(changes:Partial<StoryStageEnvironment>){edit([{kind:"update_environment",changes}]);}
 async function handoff(){
  if(!snapshot||snapshot.dirty||!snapshot.revision)return;
  const target=active?`优先查看对象 ${active.name}（ID ${active.id}）在 ${at} 秒的表演。`:`优先查看 ${at} 秒的机位和表演。`;
  const ok=await copyText(`Forma 项目 ${projectId} 的剧情影棚，已保存 r${snapshot.revision}。\n${target}\n通过 node scripts/director.mjs call getStoryStage --json '{"project_id":${projectId}}' 读取完整场景。用 actions --name patchStoryStage 查看接口。按对象 ID 和秒数提交局部 operations，携带刚读到的 expected_revision；如果版本冲突，重读并对照目标对象，不覆盖人工改动。物体解构与重组用 set_transfer，先核对 from、to 和起止秒数。空间转场用 update_field，分轨用 set_field_track 和 remove_field_track，绑定对象用 update_object 的 field_response、field_delay。getStoryStage 传 director:true 获取说明，传 preview:{expected_revision,operations} 和 sample_seconds 试算后再提交。环境修改用 update_environment；光影与画质用 set_render_direction，环境声用 set_environment_sound。它们不改演员、走位和镜头。空白新场景可用 buildStoryStageEnvironment 一次搭好环境。只能写数据，不能在场景中执行脚本。`);
  setNotice(ok?"已复制给 AI 的接续指令。":"复制未成功，可导出场景 JSON。");
 }
 if(!stage||!snapshot||!sample)return <section aria-label="剧情影棚编辑器"><p role={error?"alert":"status"}>{error||"正在载入剧情影棚…"}</p>{error&&<button type="button" onClick={()=>void load(false)}>重试</button>}</section>;
 const blocked=play||pending;
 const fx=stage.spring??springDefault;
 const layers=sampleTracks(stage,time).tracks;
 const setFx=(patch:Partial<Spring>)=>edit([{kind:"update_scene",changes:{spring:{...fx,...patch}}}]);
 const environment=stage.environment??DEFAULT_STORY_STAGE_ENVIRONMENT;
 const points=active?active.keys:stage.camera.keys;
 const referenceReady=Boolean(snapshot.revision&&!snapshot.dirty&&!blocked);
 const selectionLabel=active?.name??"镜头";
 const currentPoint=points.some(k=>k.time===at);
 function closeTools(){if(sceneTools.current)sceneTools.current.open=false;}
 function undo(){
  const previous=history.at(-1);if(!previous||!snapshot)return;
  setHistory(history.slice(0,-1));setSnapshot({...snapshot,stage:previous,dirty:true});seek(Math.min(time,previous.duration));setError("");
 }
 return <section className="story-stage" aria-label="剧情影棚编辑器">
  <header className="story-header">
   <div className="story-heading"><span className="story-eyebrow">FORMA / PREVIS</span><h2>剧情影棚</h2><p title={stage.title}>{stage.title}</p></div>
   <div className="story-header-tools">
    <span role="status" className="story-status" data-dirty={snapshot.dirty}>{snapshot.dirty?"有未保存改动":snapshot.revision?"已保存 · r"+snapshot.revision:"尚未保存"}</span>
    <button type="button" className="app-button" disabled={blocked||!history.length} onClick={undo}>撤销</button>
    <details className="story-menu" ref={sceneTools} onKeyDown={e=>{if(e.key==="Escape"&&sceneTools.current?.open){e.stopPropagation();closeTools();sceneTools.current?.querySelector("summary")?.focus();}}}>
     <summary className="app-button">场景工具</summary>
     <div className="story-menu-body">
      <label className="story-plain">场景名称<input key={stage.title} aria-label="场景名称" defaultValue={stage.title} maxLength={100} disabled={blocked}
       onBlur={e=>{if(e.target.value.trim())edit([{kind:"update_scene",changes:{title:e.target.value.trim()}}]);}}/></label>
      <fieldset disabled={blocked}><Numeric label="时长（秒）" value={stage.duration} min={.5} max={120} change={duration=>{if(edit([{kind:"update_scene",changes:{duration}}])&&time>duration)seek(duration);}}/></fieldset>
      <div className="story-menu-actions">
       <button type="button" className="app-button" disabled={blocked} onClick={()=>{seed(true);closeTools();}}>载入示例</button>
       <button type="button" className="app-button" disabled={blocked} onClick={()=>{seed(false);closeTools();}}>空白场景</button>
       <button type="button" className="app-button" disabled={blocked} onClick={()=>importInput.current?.click()}>导入场景 JSON</button>
       <button type="button" className="app-button" onClick={()=>{saveFile({format:"forma-story-stage/v1",source_revision:snapshot.revision,stage});closeTools();}}>导出场景 JSON</button>
       <button type="button" className="app-button" disabled={!referenceReady} onClick={()=>{void handoff();closeTools();}}>复制 AI 接续</button>
       <button type="button" className="app-button" disabled={pending||snapshot.dirty} onClick={()=>{void load(true);closeTools();}}>读取项目最新版</button>
      </div>
     </div>
    </details>
    <input type="file" ref={importInput} accept=".json,application/json" hidden onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)closeTools();void importScene(file);}}/>
    <button type="button" className="app-button story-primary" onClick={()=>void save()} disabled={!snapshot.dirty||pending}>保存场景</button>
   </div>
  </header>
  {error&&<p role="alert" className="story-error">{error}{conflict?"。你的草稿还在。先导出 JSON，再读取其他人的新版本。":""}</p>}
  {conflict&&<button type="button" className="app-button story-recovery" disabled={pending} onClick={()=>{saveFile({format:"forma-story-stage/v1",stage});void load(true);}}>导出当前草稿并读取新版本</button>}
  <div className="story-main">
   <div className="story-center" tabIndex={-1} ref={monitor}>
    <div className="story-views">
     <div className="story-segmented" role="group" aria-label="视口模式">
      <button type="button" className="app-button" aria-pressed={view==="editor"} onClick={()=>{viewportRef.current?.clearFaceFocus();setView("editor");}}>排练视角</button>
      <button type="button" className="app-button" aria-pressed={view==="shot"} onClick={()=>setView("shot")}>镜头预览</button>
     </div>
     {active?.kind==="actor"&&<button type="button" className="app-button" onClick={()=>{if(viewportRef.current?.focusActorFace(active.id)){setView("editor");}else setError("演员面部预览尚未就绪");}}>面部特写</button>}
     {view==="editor"&&<><div className="story-segmented story-gizmo" role="group" aria-label="三维操作">
       <button type="button" className="app-button" aria-pressed={effectiveTool==="translate"} onClick={()=>{viewportRef.current?.clearFaceFocus();setTool("translate");}}>移动</button>
       <button type="button" className="app-button" aria-pressed={effectiveTool==="rotate"} onClick={()=>{viewportRef.current?.clearFaceFocus();setTool("rotate");}}>旋转</button>
       {active?.kind==="model"&&<button type="button" className="app-button" aria-pressed={effectiveTool==="scale"} onClick={()=>setTool("scale")}>缩放</button>}
      </div>
      <button type="button" className="app-button story-adopt" disabled={blocked} onClick={()=>{
       const camera=viewportRef.current?.getInspectionCamera();
       if(!camera){setError("当前视角无法保存，请先打开三维视口。");return;}
       if(edit([{kind:"set_camera_key",key:{time:at,position:camera.position,target:camera.target}}])){
        setView("shot");setNotice("已把 "+display(at)+" 的排练视角存为镜头。");
       }
      }} aria-label="把当前视角存为机位" title="把当前视角存为机位">存为机位</button></>}
     <div className="story-monitor-actions">
      <button type="button" className="app-button" aria-label="构图辅助线" title="三分构图线" aria-pressed={guides} onClick={()=>setGuides(!guides)}>
       <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3v18M16 3v18M3 8h18M3 16h18"/></svg>
      </button>
      <button type="button" className="app-button" ref={focusButton} aria-pressed={focusMode} title={focusMode?"退出沉浸（Esc）":"沉浸模式"} onClick={()=>setFocusMode(!focusMode)}>
       <svg viewBox="0 0 24 24" aria-hidden="true"><path d={focusMode?"M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6":"M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"}/></svg>
       {focusMode?"退出沉浸":"沉浸"}
      </button>
     </div>
    </div>
    <div className="story-shot" data-story-view={view} data-guides={guides || undefined}>
     <StoryViewport ref={viewportRef} stage={stage} time={time} view={view} selectedId={selected} onSelect={setSelected} tool={effectiveTool}
      onTransform={blocked||poseLocked?undefined:(id,p,final)=>{if(final)objectPoint(id,p);}} onRigReports={setRigReports} onQuality={setPreviewQuality}/>
    </div>
    <div className="story-timeline" aria-label="剧情时间轴">
     <div className="story-timeline-heading">
      <div className="story-track"><strong title={selectionLabel}>{selectionLabel}</strong><span>{currentPoint?"当前有记录":active?.kind==="actor"?"表演轨":active?"物体轨":"机位轨"}</span></div>
      {onDirectorReference&&<button type="button" className="app-button story-reference" disabled={!referenceReady}
       title={referenceReady?"引用当前对象或机位和时间":blocked?"暂停播放后引用":"先保存场景再引用"}
       onClick={()=>onDirectorReference({revision:snapshot.revision,time:at,...(active?{objectId:active.id}:{})})}>引用导演数据</button>}
      <div className="story-bpm" aria-label="动效拍格">
       {stage.bpm==null?<button type="button" className="app-button" disabled={blocked} onClick={()=>edit([{kind:"update_scene",changes:{bpm:DEFAULT_MOTION_BPM}}])}>启用 {DEFAULT_MOTION_BPM} BPM</button>
        :<><Numeric label="BPM" value={stage.bpm} min={MIN_BPM} max={MAX_BPM} step={1} change={bpm=>edit([{kind:"update_scene",changes:{bpm}}])}/>
         <button type="button" className="app-button story-quiet" disabled={blocked} onClick={()=>edit([{kind:"update_scene",changes:{bpm:null}}])}>关闭拍格</button></>}
      </div>
     </div>
     {stage.bpm!=null&&<div className="story-beat-rail" aria-hidden="true">{beatGridTicks(stage.duration,stage.bpm).map(tick=><i key={tick.beat} data-bar={tick.bar||undefined} style={{left:(tick.time/stage.duration*100)+"%"}}/>)}</div>}
     <fieldset className="spring-controls" disabled={blocked}>
      <strong>空间渲染</strong>
      {(["关","圆形","方形","横扫"] as const).map(mode=><button key={mode} type="button" className="app-button" aria-pressed={fx.mode===mode} onClick={()=>setFx({mode})}>{mode}</button>)}
      {fx.mode!=="关"&&<>
       <select disabled={layers.some(l=>l.track.target!=="对象")} aria-label="场景布景" value={fx.set??"溪谷"} onChange={e=>setFx({set:e.currentTarget.value as Spring["set"]})}>{["溪谷","街道","仅对象"].map(v=><option key={v}>{v}</option>)}</select>
       {active&&<label>所选对象<select aria-label="对象响应" value={active.field_response??"不参与"} onChange={e=>edit([{kind:"update_object",id:active.id,changes:{field_response:e.currentTarget.value as StoryStageObject["field_response"]}}])}>{["不参与","生长","聚合","旋入"].map(v=><option key={v}>{v}</option>)}</select></label>}
       <select aria-label="光影风格" value={fx.style} onChange={e=>setFx({style:e.currentTarget.value as Spring["style"]})}>{["晴昼","晚霞","月夜"].map(v=><option key={v}>{v}</option>)}</select>
       <button type="button" className="app-button" aria-pressed={fx.reverse} onClick={()=>setFx({reverse:!fx.reverse})}>逆转</button>
       {fx.progress?.length?<span>导演进度轨 · {fx.progress.length} 点 <button type="button" className="app-button" onClick={()=>setFx({progress:[]})}>恢复匀速</button></span>:null}
       <details><summary>影响场参数</summary><div>
       {([["x","起点 X",-5,5],["z","起点 Z",-5,5],["width","波宽",.4,4],["noise","扰动",0,1],["wind","风力",0,2],["start","开始比例",0,Math.min(.8,fx.end-.05)],["end","结束比例",Math.max(.2,fx.start+.05),1]] as const).map(([key,label,min,max])=>
        <label key={key}>{label}<input type="range" disabled={fx.mode==="横扫"&&(key==="x"||key==="z")} aria-label={label} min={min} max={max} step=".01" value={fx[key]} onChange={e=>setFx({[key]:e.currentTarget.valueAsNumber})}/>{fx[key].toFixed(2)}</label>)}
       </div></details>
       {active&&layers.length>0&&<label>绑定轨道<select aria-label="绑定轨道" value={active.field_track??""} onChange={e=>edit([{kind:"update_object",id:active.id,changes:{field_track:e.currentTarget.value||null}}])}><option value="">主场</option>{layers.map(l=><option key={l.track.id}>{l.track.id}</option>)}</select></label>}
       <details className="field-layers"><summary>导演分轨 · {layers.length}</summary>
        {layers.map(({track,settings,progress})=>settings&&<section key={track.id}>
         <strong>{track.target} · {track.id}</strong>
         <progress value={progress} max={1}/>{Math.round(progress*100)}%
         <button type="button" className="app-button" onClick={()=>edit([{kind:"set_field_track",id:track.id,changes:{exit:!track.exit}}])}>{track.exit?"退场":"入场"}</button>
         {(["start","end"] as const).map(k=><label key={k}>{k==="start"?"起":"止"} {Number((settings[k]*stage.duration).toFixed(2))} 秒<input type="range" aria-label={track.id+" "+k} step=".01" min={k==="start"?0:Math.max(.2,settings.start+.05)} max={k==="end"?1:Math.min(.8,settings.end-.05)} value={settings[k]} onChange={e=>edit([{kind:"set_field_track",id:track.id,changes:{options:{[k]:e.currentTarget.valueAsNumber}}}])}/></label>)}
         <button type="button" className="app-button" disabled={stage.objects.some(o=>o.field_track===track.id)} onClick={()=>edit([{kind:"remove_field_track",id:track.id}])}>移除</button>
        </section>)}
        {(["街道","溪谷","对象"] as const).map(target=><button type="button" className="app-button" key={target} disabled={layers.length>=12||(target!=="对象"&&layers.some(l=>l.track.target===target))} onClick={()=>{
         let n=1;while(layers.some(l=>l.track.id==="fx"+n))n++;
         edit([{kind:"set_field_track",id:"fx"+n,changes:{target}}]);
        }}>＋{target}</button>)}
       </details>
      </>}
     </fieldset>
     <details className="transfer-panel">
      <summary>粒子转化 · {stage.transfers?.length??0} 组</summary>
      <fieldset disabled={blocked} className="spring-controls">
       {stage.transfers?.map(t=><section key={t.id}>
        <strong>{t.id}</strong>
        {(["from","to"] as const).map(k=><label key={k}>{k==="from"?"来源":"目标"}<select aria-label={t.id+" "+k} value={t[k]} onChange={e=>edit([{kind:"set_transfer",id:t.id,changes:{[k]:e.currentTarget.value}}])}>{stage.objects.map(o=><option value={o.id} key={o.id} disabled={o.id!==t[k]&&stage.transfers?.some(x=>x.from===o.id||x.to===o.id)}>{o.name}</option>)}</select></label>)}
        <button className="app-button" type="button" onClick={()=>seek((t.start+t.end)/2)}>看中点</button>
        <button className="app-button" type="button" onClick={()=>edit([{kind:"remove_transfer",id:t.id}])}>移除</button>
        <div>{([["start","开始秒",0,t.end-.1,.01],["end","结束秒",t.start+.1,stage.duration,.01],["arc","弧高",-10,10,.1],["bend","纵深",-10,10,.1],["spread","扩散",0,4,.01],["turns","旋转圈数",-5,5,.1],["count","粒子数",64,8192,1],["stagger","错峰",0,.6,.01]] as const).map(([k,label,min,max,step])=><Numeric key={k} label={label} min={min} max={max} step={step} value={t[k]} change={v=>edit([{kind:"set_transfer",id:t.id,changes:{[k]:v}}])}/>)}
        <label>颜色<input type="color" value={t.tint} onChange={e=>edit([{kind:"set_transfer",id:t.id,changes:{tint:e.currentTarget.value}}])}/></label></div>
       </section>)}
       <button className="app-button" type="button" onClick={()=>{
         const free=stage.objects.filter(o=>!stage.transfers?.some(t=>t.from===o.id||t.to===o.id));
         if(!free[0]||!free[1]){setError("请先添加两个未参与转化的对象");return}
         let n=1;while(stage.transfers?.some(t=>t.id==="flow"+n))n++;
         edit([{kind:"set_transfer",id:"flow"+n,changes:{from:free[0].id,to:free[1].id,start:0,end:stage.duration}}]);
       }}>＋ 新增转化</button>
      </fieldset>
     </details>
     <div className="story-render-status" aria-label="渲染状态">
      <strong>渲染方向 {stage.render_direction?"已启用":"原始"}</strong>
      {stage.render_direction&&<span>预览档位 {previewQuality==="draft"?"草稿":previewQuality==="final"?"精细":previewQuality==="balanced"?"均衡":stage.render_direction.quality==="draft"?"草稿":stage.render_direction.quality==="final"?"精细":"均衡"}</span>}
      <span>声音 {stage.environment_audio?.length??0} 层</span>
      {stage.render_direction?.quality==="auto"&&<small>最终导出固定走精细档</small>}
      {soundIssues.map(issue=><small key={issue} className="environment-sound-issue">{issue}</small>)}
     </div>
     <details className="render-direction-panel">
      <summary>渲染品质与环境声 {stage.render_direction?" · 已启用":" · 原始"} {stage.environment_audio?.length?(" · "+stage.environment_audio.length+" 声轨"):""}</summary>
      <fieldset className="spring-controls" disabled={blocked}>
       {!stage.render_direction?<button type="button" className="app-button" onClick={()=>edit([{kind:"set_render_direction",changes:renderPresets["自然柔光"]}])}>启用渲染方向</button>:<>
        <label>实时画质<select aria-label="实时画质" value={stage.render_direction.quality} onChange={e=>edit([{kind:"set_render_direction",changes:{quality:e.currentTarget.value as RenderDirection["quality"]}}])}><option value="draft">草稿</option><option value="balanced">均衡</option><option value="auto">自动</option><option value="final">精细</option></select></label>
        {Object.entries(renderPresets).map(([name,changes])=><button key={name} type="button" className="app-button" onClick={()=>edit([{kind:"set_render_direction",changes}])}>{name}</button>)}
        <button type="button" className="app-button" onClick={()=>edit([{kind:"clear_render_direction"}])}>恢复原始</button>
        <details><summary>美术参数</summary><div>
         {([["exposure","曝光",.45,2.2],["saturation","饱和",0,1.8],["contrast","明暗对比",.55,1.55],["warmth","冷暖",-.35,.35],["bloom","柔光辉光",0,.8],["mist","空气透视",0,1],["rim","轮廓光",0,2],["detail","材质细节",0,1],["vignette","暗角",0,.6]] as const).map(([k,label,min,max])=><label key={k}>{label} {stage.render_direction![k].toFixed(2)}<input type="range" aria-label={label} min={min} max={max} step=".01" value={stage.render_direction![k]} onChange={e=>edit([{kind:"set_render_direction",changes:{[k]:e.currentTarget.valueAsNumber}}])}/></label>)}
        </div></details>
        <details><summary>空间表面与阴影（可选）</summary><div>
         {([["floor_reflection","地面镜像反射",0,.85],["reflection_ripple","水纹扰动",0,1],["world_grain","世界空间材质颗粒",0,1]] as const).map(([k,label,min,max])=><label key={k}>{label} {(stage.render_direction![k]??0).toFixed(2)}<input type="range" aria-label={label} min={min} max={max} step=".01" value={stage.render_direction![k]??0} onChange={e=>edit([{kind:"set_render_direction",changes:{[k]:e.currentTarget.valueAsNumber}}])}/></label>)}
         <label>阴影接收面坡度修正<input aria-label="阴影接收面坡度修正" type="checkbox" checked={stage.render_direction.slope_shadows??false} onChange={e=>edit([{kind:"set_render_direction",changes:{slope_shadows:e.currentTarget.checked}}])}/></label>
         <small>反射限水平地面，保留真实遮挡，水纹按场景秒数；颗粒与坡度修正限原生标准材质的地面和刚性道具，不改演员或导入模型。</small>
        </div></details>
        <small>实时画质只影响预演；原生光栅导出固定精细档。关闭后恢复旧画面。</small>
       </>}
      </fieldset>
      <fieldset className="spring-controls" disabled={blocked}>
       <strong>环境声轨</strong><button className="app-button" type="button" disabled={(stage.environment_audio?.length??0)>=4} aria-expanded={soundPicker} onClick={()=>setSoundPicker(v=>!v)}>＋ 从资料库添加音源</button>
       {soundPicker&&<section className="environment-sound-picker" aria-label="从声音资料库添加">
        <label className="story-plain">搜索音源<input type="search" aria-label="搜索音源" value={soundQuery} onChange={e=>{setSoundQuery(e.target.value);setSoundLimit(8)}} disabled={blocked}/></label>
        {soundCatalog.isError?<p role="alert">声音库读取失败</p>:soundCatalog.isPending?<span>正在读取声音库…</span>:soundRows.length?soundRows.slice(0,soundLimit).map(row=><button type="button" className="app-button" key={row.ref} onClick={()=>void addEnvironmentSound(row.ref,row.name)}>{favorites.resources.has(row.id)?"★ ":""}{row.name}</button>):<span>未安装可用音源。请先安装对应声音资源包。</span>}
        {soundRows.length>soundLimit&&<button type="button" className="app-button" onClick={()=>setSoundLimit(n=>n+8)}>更多音源</button>}
        <button type="button" className="app-button story-quiet" onClick={()=>setSoundPicker(false)}>收起声音库</button>
       </section>}
       {(stage.environment_audio??[]).map(a=><section className="environment-sound-row" key={a.id}>
        <strong>{a.id} · {a.asset.ref.split("/").at(-1)}</strong>
        {soundIssues.filter(issue=>issue.startsWith(a.id+"：")).map(issue=><small key={issue} className="environment-sound-issue">{issue}</small>)}
        <label>增益<input type="range" aria-label={a.id+" 音量"} min="0" max=".8" step=".01" value={a.gain} onChange={e=>edit([{kind:"set_environment_sound",id:a.id,changes:{gain:e.currentTarget.valueAsNumber}}])}/></label>
        <select aria-label={a.id+" 联动"} value={a.link} onChange={e=>{const link=e.currentTarget.value as typeof a.link;edit([{kind:"set_environment_sound",id:a.id,changes:{link,track_id:link==="track"?layers[0]?.track.id:null}}])}}><option value="constant">常量</option><option value="master">主影响场</option><option value="track" disabled={!layers.length}>独立分轨</option></select>
        {a.link==="track"&&<select aria-label={a.id+" 声音分轨"} value={a.track_id??""} onChange={e=>edit([{kind:"set_environment_sound",id:a.id,changes:{track_id:e.currentTarget.value}}])}>{layers.map(l=><option key={l.track.id}>{l.track.id}</option>)}</select>}
        <label><input type="checkbox" checked={a.invert} onChange={e=>edit([{kind:"set_environment_sound",id:a.id,changes:{invert:e.currentTarget.checked}}])}/>反向</label>
        <small>当前 {Math.round((environmentSoundSamples(stage,time).find(g=>g.id===a.id)?.gain??0)*100)}%</small>
        <button type="button" className="app-button" onClick={()=>edit([{kind:"remove_environment_sound",id:a.id}])}>移除</button>
       </section>)}
      <small>按播放开启本机声音，暂停或拖时间轴停止；已绑定环境声将进入光栅导出。</small>
      </fieldset>
     </details>
     <div className="story-time-row">
      <button type="button" className="app-button story-primary" disabled={pending} onClick={()=>{if(play){setPlay(false);return;}timing.current=time>=stage.duration?0:time;if(time>=stage.duration)setTime(0);if(stage.environment_audio?.length)void audioPlayer.current?.enable().catch(()=>setError("浏览器未允许播放声音"));setPlay(true);}}>{play?"暂停":"播放"}</button>
      <input type="range" aria-label="播放位置（秒）" disabled={pending} min="0" max={stage.duration} step=".01" value={time} onChange={e=>seek(e.currentTarget.valueAsNumber)}/>
      <output>{display(time)} / {display(stage.duration)}</output>
     </div>
     {active?.face&&<div className="story-face-timeline" aria-label="独立表情轨"><strong>表情轨</strong><div className="story-face-rail">{active.face.keys.map(k=><button key={k.time} type="button" title={"表情 "+display(k.time)} aria-label={"跳到表情 "+display(k.time)} aria-pressed={at===k.time} style={{left:(k.time/stage.duration*100)+"%"}} onClick={()=>seek(k.time)}/>)}</div></div>}
     {points.length>0&&<div className="story-cues" aria-label="时间点">
      {points.map(k=><button key={k.time} type="button" className="app-button"
       aria-pressed={at===k.time} title={"cue" in k?String(k.cue??""):"镜头位置"} onClick={()=>seek(k.time)}>{display(k.time)}{"cue" in k&&typeof k.cue==="string"&&k.cue?" · "+k.cue:""}</button>)}
     </div>}
    </div>
    <p className="story-hint story-view-hint">{view==="editor"?"拖彩色轴摆位，拖空白处转视角；滚轮或双指缩放。":"正在看已编排的机位，不会跟随排练视角变化。"}</p>
    {!focusMode && <div className="story-jumps">
     <button type="button" className="app-button" onClick={()=>jumpTo(scenePanel.current)}>布景与道具 ↓</button>
     <button type="button" className="app-button" onClick={()=>jumpTo(inspectorPanel.current)}>场景属性 ↓</button>
    </div>}
    <details className="story-physics-report">
     <summary><span className="story-physics-badge" data-warning={sample.diagnostics.penetrations.length>0}>空间检查 · {sample.diagnostics.penetrations.length} 项穿模 · {sample.diagnostics.contacts.length} 项接触</span></summary>
     <p className="story-hint">当前采样时刻 {display(at)}。只报告支持的碰撞形状；真实网格与骨骼内部不作精确保证。</p>
     <ul>
      {sample.diagnostics.penetrations.map((p,i)=><li key={"collision-"+i}>{stage.objects.find(o=>o.id===p.a)?.name??p.a} × {p.b==="$floor"?"地面":stage.objects.find(o=>o.id===p.b)?.name??p.b}：{p.depth.toFixed(3)} m{p.approximate?"（近似）":""}</li>)}
      {sample.diagnostics.contacts.map((p,i)=><li key={"contact-"+i}>{stage.objects.find(o=>o.id===p.object_id)?.name??p.object_id} → {stage.objects.find(o=>o.id===p.target_id)?.name??p.target_id}：锚点偏差 {p.error.toFixed(4)} m</li>)}
      {sample.diagnostics.unsupported.map((p,i)=><li key={"unsupported-"+i}>{stage.objects.find(o=>o.id===p.object_id)?.name??p.object_id}：未检测 · {p.reason}</li>)}
     </ul>
     <StoryStageAudit stage={stage} blocked={blocked} seek={seek}/>
    </details>
    <ClayDrivePanel projectId={projectId} revision={snapshot.revision} dirty={snapshot.dirty} stage={stage} time={time} capture={async pass=>{
      setView("shot");
      await new Promise(resolve=>window.setTimeout(resolve,80));
      return viewportRef.current?.captureShot(pass)??null;
    }}/>
    <StoryStageOutput projectId={projectId} revision={snapshot.revision} dirty={snapshot.dirty} blocked={blocked} duration={stage.duration} hasAudio={!!stage.environment_audio?.length} rasterOnly={!!(stage.render_direction||stage.spring&&stage.spring.mode!=="关"||stage.transfers?.length||stage.field_tracks?.length)} onTrace={async denoise=>{
      if(!viewportRef.current)throw Error("影棚视口还未就绪。");
      setPending(true);
      try{
       const result=await viewportRef.current.capturePathTrace(denoise);
       const a=document.createElement("a");a.download="Forma-路径追踪-"+(snapshot.dirty?"草稿":"r"+snapshot.revision)+"-"+at.toFixed(2)+".png";a.href=result.png;a.click();
       return "已导出 "+result.report.samples+" 样本/像素 · "+result.report.bounces+" 路径段"+(result.report.denoised?" · 几何引导降噪":" · 原始光追")+(result.report.warnings.length?"；"+result.report.warnings.join("；"):"");
      }finally{setPending(false);}
    }}/>

   </div>
   <aside className="story-scene" aria-label="布景" tabIndex={-1} ref={scenePanel}>
    <button type="button" className="app-button story-return" onClick={()=>jumpTo(monitor.current)}>↑ 返回取景区</button>
    <div className="story-title-bar"><strong>布景</strong><button type="button" className="app-button story-quiet" aria-pressed={!active&&view==="shot"} onClick={()=>{setSelected(null);setView("shot");}}>编辑机位</button></div>
    <ul className="story-object-list" aria-label="场景对象">
     {stage.objects.map(o=><li key={o.id}><button type="button" className="app-button" aria-pressed={selected===o.id}
      onClick={()=>setSelected(o.id)}><i style={{background:o.color}}/><span className="story-object-name">{o.name}</span><small>{labels[o.kind]}{sample.diagnostics.penetrations.some(p=>p.a===o.id||p.b===o.id)?" · 穿模":""}</small></button></li>)}
    </ul>
    {!stage.objects.length&&<p className="story-hint story-empty">添加道具或演员开始摆场。</p>}
    <fieldset className="story-add" aria-label="放入场景" disabled={blocked||stage.objects.length>=48}>
     <legend>添加到场景</legend>
     <button type="button" className="app-button" onClick={()=>add("box",{kind:"text",text:"飞鸟"})}>文字</button>
     <button type="button" className="app-button" onClick={()=>add("box",{kind:"star"})}>图形</button>
     {(Object.keys(labels) as StoryStageKind[]).map(k=><button key={k} type="button" className="app-button" aria-expanded={k==="model"?modelPicker:undefined} aria-label={k==="model"?"三维模型":undefined} title={k==="model"?"从三维模型库添加":undefined} onClick={()=>add(k)}>
       <svg viewBox="0 0 24 24" aria-hidden="true"><path d={propIcons[k]}/></svg>
       {k==="model"?"模型":labels[k]}</button>)}
    </fieldset>
    {modelPicker&&<section className="story-model-picker" aria-label="从三维模型库添加">
     <label className="story-plain">搜索模型<input type="search" value={modelQuery} onChange={e=>{setModelQuery(e.target.value);setModelLimit(8)}} disabled={blocked}/></label>
     {modelCatalog.isError?<p role="alert">模型库读取失败</p>:modelCatalog.isPending?<p role="status">正在读取模型库…</p>:<>
       {!modelRows.length&&<p className="story-hint">没有适用的模型。请先在设计资料库保存 GLB。</p>}
       <ul className="story-object-list" aria-label="可添加三维模型">{modelRows.slice(0,modelLimit).map(item=>{
         const file=item.files?.find(f=>isLocalModelFile(f.ref)&&f.model);
         const pin=storyStageModelSchema.safeParse({resource_id:item.id,ref:file?.ref,sha256:file?.model?.sha256,bytes:file?.model?.bytes});
         return <li key={item.id}><button type="button" className="app-button" disabled={blocked||stage.objects.length>=48||!pin.success}
          title={pin.success?"引用同一 GLB 原件":"缺少原件指纹，请在模型库重新登记"}
          onClick={()=>{if(pin.success)addModel(pin.data,item.title)}}><span>{favorites.resources.has(item.id)?"★ ":""}{item.title}</span><small>GLB</small></button></li>
       })}</ul>
       {modelRows.length>modelLimit&&<button type="button" className="app-button" onClick={()=>setModelLimit(n=>n+8)}>更多模型</button>}
     </>}
     <button type="button" className="app-button story-quiet" onClick={()=>setModelPicker(false)}>收起模型库</button>
    </section>}
   </aside>
   <aside className="story-inspector" aria-label="场景属性" tabIndex={-1} ref={inspectorPanel}>
    <button type="button" className="app-button story-return" onClick={()=>jumpTo(monitor.current)}>↑ 返回取景区</button>
    <div className="story-title-bar"><strong>属性</strong><time className="story-inspector-at">{display(at)}</time></div>
    <fieldset disabled={blocked} className="story-inspector-fields">
     {active&&pose?<div key={active.id}>
      <div className="story-entity"><span>{labels[active.kind]}</span><h3>{active.name}</h3></div>
      {active.kind==="box"&&<fieldset disabled={blocked}><label className="story-plain">图文类型<select aria-label="图文类型" value={active.graphic?.kind??"box"} onChange={e=>{
       const k=e.currentTarget.value as "box"|"text"|"ring"|"star"|"diamond";
       edit([{kind:"update_object",id:active.id,changes:{graphic:k==="box"?null:k==="text"?{kind:"text",text:"飞鸟"}:{kind:k}}}]);
      }}>{[["box","方块"],["text","文字"],["star","星形"],["ring","圆环"],["diamond","菱形"]].map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
      {active.graphic?.kind==="text"&&<label className="story-plain">文字内容<input key={active.id+active.graphic.text} aria-label="文字内容" defaultValue={active.graphic.text} maxLength={24} onBlur={e=>{const text=e.currentTarget.value.trim();if(text)edit([{kind:"update_object",id:active.id,changes:{graphic:{kind:"text",text}}}]);else e.currentTarget.value=active.graphic?.kind==="text"?active.graphic.text:""}}/></label>}</fieldset>}
      {active.kind==="actor"&&<><label className="story-plain">角色画风<select aria-label="角色画风" value={active.actor_look?.kind??"original"} onChange={e=>{
       edit([{kind:"update_object",id:active.id,changes:{actor_look:e.target.value==="line-art"?{kind:"line-art",ink:"#25333c",stroke:.004}:null}}]);
      }}><option value="original">原始材质</option><option value="line-art">三维清线漫画</option></select></label>
      {active.actor_look&&<><label className="story-plain">角色造型<select aria-label="角色造型" value={active.actor_look.character??"human"} onChange={e=>edit([{kind:"update_object",id:active.id,changes:{actor_look:{...active.actor_look!,character:e.target.value as "human"|"cat",persona:e.target.value==="cat"?undefined:active.actor_look!.persona}}}])}><option value="human">小人</option><option value="cat">小猫</option></select></label>
       <label className="story-plain">内部材质<select aria-label="角色内部材质" value={active.actor_look.surface??"flat"} onChange={e=>edit([{kind:"update_object",id:active.id,changes:{actor_look:{...active.actor_look!,surface:e.target.value as "flat"|"cel"|"storybook",persona:e.target.value==="storybook"?active.actor_look!.persona:undefined}}}])}><option value="flat">平涂</option><option value="cel">赛璐珞分层 + 材质纹理</option><option value="storybook">复古手绘纸面</option></select></label>
       {active.actor_look.surface==="storybook"&&active.actor_look.character!=="cat"&&<label className="story-plain">纸墨人物系列<select aria-label="纸墨人物系列" value={active.actor_look.persona??"classic"} onChange={e=>{const id=e.target.value as StorybookPersonaId|"classic",profile=id==="classic"?undefined:storybookPersonas[id];edit([{kind:"update_object",id:active.id,changes:{actor_look:{...active.actor_look!,character:"human",persona:profile?.id,...(profile?{ink:"#4d3b34",stroke:.004}: {})},...(profile?{color:profile.shirt}:{})}}]);}}><option value="classic">经典基础人物</option>{storybookPersonaIds.map(id=><option key={id} value={id}>{storybookPersonas[id].name} · {storybookPersonas[id].label}</option>)}</select></label>}
       <label className="story-plain">线稿颜色<input type="color" aria-label="线稿颜色" value={active.actor_look.ink} onChange={e=>edit([{kind:"update_object",id:active.id,changes:{actor_look:{...active.actor_look!,ink:e.target.value}}}])}/></label>
       <Numeric label="线宽（毫米）" value={active.actor_look.stroke*1000} min={1.5} max={9} step={.5} change={n=>edit([{kind:"update_object",id:active.id,changes:{actor_look:{...active.actor_look!,stroke:n/1000}}}])}/>
       <p className="story-hint">清线的面部曲线贴在真实三维头部，光栅渲染保留遮挡。与原表情轨和骨骼动作共用。</p></>}
      </>}
      {active.kind!=="actor"&&active.kind!=="model"&&<label className="story-plain">内部材质<select aria-label="道具内部材质" value={active.surface_profile?.kind==="storybook"?"paper-"+active.surface_profile.role:active.surface_profile?.role??"original"} onChange={e=>{const choice=e.target.value,role=choice.replace(/^paper-/,"");edit([{kind:"update_object",id:active.id,changes:{surface_profile:choice==="original"?null:{kind:choice.startsWith("paper-")?"storybook":"cel",role:role as "plain"|"fur"|"fabric"|"wood"|"water"|"stone"|"metal"}}}]);}}><option value="original">原材质</option><option value="plain">赛璐珞纯色</option><option value="wood">木纹</option><option value="water">水纹</option><option value="fabric">布纹</option><option value="fur">毛色</option><option value="stone">石质</option><option value="metal">拉丝金属</option><option value="paper-plain">手绘纸面</option><option value="paper-wood">手绘木纹</option><option value="paper-water">手绘水色</option><option value="paper-fabric">手绘布纹</option><option value="paper-fur">手绘毛色</option><option value="paper-stone">手绘石质</option><option value="paper-metal">手绘金属</option></select></label>}
      {(active.kind==="actor"||active.rig)&&<><label className="story-plain">表演<select aria-label="表演" disabled={poseLocked} value={pose.gesture} onChange={e=>objectPoint(active.id,{gesture:e.target.value as StoryStageGesture})}>
       {Object.entries(gestures).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
       {active.kind==="actor"&&<button type="button" className="app-button" disabled={rigidMode==="static"||rigidMode==="dynamic"||constrained} onClick={walk}>向前走两米</button>}</>}
      {active.model&&<StoryRigPanel key={active.id+":"+active.model.sha256+":"+JSON.stringify(active.rig??null)}
       report={rigReports[active.id]?.modelKey===active.model.ref+":"+active.model.sha256?rigReports[active.id]:undefined}
       rig={active.rig} modelSha={active.model.sha256} apply={rig=>{edit([{kind:"update_object",id:active.id,changes:{rig}}]);}} clear={()=>{
        // Keep every authored transform, scale and note. Remove only joint drive.
        edit([{kind:"update_object",id:active.id,changes:{rig:null,gesture:"idle"}},
         ...active.keys.filter(key=>key.gesture&&key.gesture!=="idle").map(key=>({kind:"set_object_key" as const,id:active.id,key:{...key,gesture:"idle" as const}}))]);
       }}/>}
      {(active.kind==="actor"||active.model)&&<StoryFacePanel key={active.id+":"+(active.model?.sha256??"native")}
       track={active.face} value={pose.face} at={at} duration={stage.duration} modelSha={active.model?.sha256}
       morphNames={active.model&&rigReports[active.id]?.modelKey===active.model.ref+":"+active.model.sha256?rigReports[active.id]?.morphNames:undefined} faceError={rigReports[active.id]?.faceError}
       apply={face=>{edit([{kind:"update_object",id:active.id,changes:{face}}]);}}
       record={keys=>{edit(keys.map(key=>({kind:"set_face_key" as const,id:active.id,key})));}}
       remove={()=>{edit([{kind:"remove_face_key",id:active.id,time:at}]);}} seek={seek}/>}
      <label className="story-plain">表演提示<input key={active.id+":"+at} aria-label="表演提示" maxLength={160}
       defaultValue={active.keys.find(k=>k.time===at)?.cue??""} placeholder="如：推门前停顿，转身招手"
       onBlur={e=>{const cue=e.currentTarget.value.trim();if(cue||active.keys.some(k=>k.time===at&&k.cue))objectPoint(active.id,{cue});}}/></label>
      <div className="story-inspector-tools"><button type="button" className="app-button" disabled={!!active.span||rigidMode==="static"||rigidMode==="dynamic"||constrained} onClick={()=>{
       edit([{kind:"set_object_key",id:active.id,key:{time:at,position:pose.position,rotation:pose.rotation,...(active.kind==="actor"||active.rig?{gesture:pose.gesture}:{}),...(active.kind==="model"?{scale:pose.scale}:{})}}]);
      }}>记录表演</button>
       <button type="button" className="app-button" disabled={!active.keys.some(k=>k.time===at)} onClick={()=>edit([{kind:"remove_object_key",id:active.id,time:at}])}>移除当前点</button>
      </div>
      <div className="story-transform">
       <fieldset disabled={poseLocked}><legend>世界位置</legend><VectorFields label="位置" value={pose.position} change={position=>objectPoint(active.id,{position})}/></fieldset>
       <fieldset disabled={poseLocked}><legend>朝向（°）</legend><VectorFields label="旋转" value={pose.rotation} min={-180} max={180} step={1} change={rotation=>objectPoint(active.id,{rotation})}/></fieldset>
      </div>
      {active.span&&<details className="story-physics-settings" open><summary>空间连接 · 自动跟随两端</summary>
       <p className="story-hint">从 {stage.objects.find(o=>o.id===active.span!.from_id)?.name??active.span.from_id} 到 {stage.objects.find(o=>o.id===active.span!.to_id)?.name??active.span.to_id}。长度、位置和朝向由实际端点求值，不使用独立位移关键帧。</p>
       <VectorFields label="起端局部锚点" value={active.span.from_anchor} change={from_anchor=>edit([{kind:"update_object",id:active.id,changes:{span:{...active.span!,from_anchor}}}])}/>
       <VectorFields label="末端局部锚点" value={active.span.to_anchor} change={to_anchor=>edit([{kind:"update_object",id:active.id,changes:{span:{...active.span!,to_anchor}}}])}/>
       <button type="button" className="app-button" onClick={()=>edit([{kind:"update_object",id:active.id,changes:{span:null}}])}>解除空间连接</button>
      </details>}
      <details className="story-physics-settings"><summary>物理与接触</summary>
       <label className="story-plain">物理模式<select aria-label="物理模式" value={active.physics?.mode??"authored"} onChange={e=>{
        const mode=e.target.value;
        if(mode==="authored"){edit([{kind:"update_object",id:active.id,changes:{physics:null}}]);return;}
        if(mode!=="static"&&mode!=="kinematic"&&mode!=="dynamic")return;
        const collider=active.physics?.collider??((active.kind==="actor"||active.kind==="model")?{kind:"box" as const,size:(active.kind==="actor"?[.7,1.8,.5]:[1,1,1]) as StoryStageVector,center:(active.kind==="actor"?[0,.9,0]:[0,.5,0]) as StoryStageVector}:undefined);
        edit([{kind:"update_object",id:active.id,changes:{physics:{...active.physics,mode,...(collider?{collider}:{}),...(mode==="dynamic"?{mass:active.physics?.mass??1,restitution:active.physics?.restitution??.2,friction:active.physics?.friction??.6,velocity:active.physics?.velocity??[0,0,0]}:{})}}}]);
       }}>
       <option value="authored">原有关键帧</option><option value="static" disabled={active.keys.length>0||!!active.contact}>静态刚体</option><option value="kinematic">关键帧碰撞体</option><option value="dynamic" disabled={active.keys.length>0}>动力刚体</option>
       </select></label>
       {active.physics?.mode==="dynamic"&&<>
        <Numeric label="质量" value={active.physics.mass??1} min={.01} max={1000} change={mass=>edit([{kind:"update_object",id:active.id,changes:{physics:{...active.physics!,mass}}}])}/>
        <Numeric label="弹性" value={active.physics.restitution??.2} min={0} max={1} change={restitution=>edit([{kind:"update_object",id:active.id,changes:{physics:{...active.physics!,restitution}}}])}/>
        <Numeric label="摩擦" value={active.physics.friction??.6} min={0} max={1} change={friction=>edit([{kind:"update_object",id:active.id,changes:{physics:{...active.physics!,friction}}}])}/>
        <fieldset><legend>初速度（m/s）</legend><VectorFields label="速度" value={active.physics.velocity??[0,0,0]} min={-20} max={20} change={velocity=>edit([{kind:"update_object",id:active.id,changes:{physics:{...active.physics!,velocity}}}])}/></fieldset>
       </>}
       {active.physics?.collider&&<>
        <p className="story-hint">碰撞盒是近似代理，不是逐三角面碰撞；请按真实角色/模型校准。</p>
        <fieldset><legend>包围盒尺寸</legend><VectorFields label="碰撞盒尺寸" value={active.physics.collider.size} min={.05} max={40} change={size=>edit([{kind:"update_object",id:active.id,changes:{physics:{...active.physics!,collider:{...active.physics!.collider!,size}}}}])}/></fieldset>
        <fieldset><legend>包围盒中心</legend><VectorFields label="碰撞盒中心" value={active.physics.collider.center} min={-100} max={100} change={center=>edit([{kind:"update_object",id:active.id,changes:{physics:{...active.physics!,collider:{...active.physics!.collider!,center}}}}])}/></fieldset>
       </>}
       <label className="story-plain">接触目标<select aria-label="接触目标" disabled={active.physics?.mode==="static"} value={active.contact?.target_id??""} onChange={e=>{
        const target_id=e.target.value;if(!target_id){edit([{kind:"update_object",id:active.id,changes:{contact:null}}]);return;}
        const prior=active.contact??{start:Math.min(at,Math.max(0,stage.duration-.1)),end:stage.duration,anchor:[0,0,0] as StoryStageVector,target_anchor:[0,1,0] as StoryStageVector};
        edit([{kind:"update_object",id:active.id,changes:{contact:{...prior,target_id,target_joint:undefined}}}]);
       }}><option value="">不绑定</option>{stage.objects.filter(o=>o.id!==active.id).map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
       {active.contact&&<>
        {stage.objects.some(o=>o.id===active.contact!.target_id&&o.kind==="actor")&&<label className="story-plain">演员骨骼锚点<select aria-label="演员骨骼锚点" value={active.contact.target_joint??""} onChange={e=>{
         const joint=e.target.value as ""|"leftHand"|"rightHand"|"leftFoot"|"rightFoot";
         edit([{kind:"update_object",id:active.id,changes:{contact:{...active.contact!,target_joint:joint||undefined,target_anchor:[0,0,0]}}}]);
        }}><option value="">角色根节点</option><option value="leftHand">左手</option><option value="rightHand">右手</option><option value="leftFoot">左脚踝</option><option value="rightFoot">右脚踝</option></select></label>}
        <Numeric label="接触起点（秒）" value={active.contact.start} min={0} max={Math.max(0,active.contact.end-.01)} step={.01} change={start=>edit([{kind:"update_object",id:active.id,changes:{contact:{...active.contact!,start}}}])}/>
        <Numeric label="接触终点（秒）" value={active.contact.end} min={active.contact.start+.01} max={stage.duration} step={.01} change={end=>edit([{kind:"update_object",id:active.id,changes:{contact:{...active.contact!,end}}}])}/>
        <fieldset><legend>本物体局部锚点</legend><VectorFields label="接触锚点" value={active.contact.anchor} min={-100} max={100} change={anchor=>edit([{kind:"update_object",id:active.id,changes:{contact:{...active.contact!,anchor}}}])}/></fieldset>
        <fieldset><legend>{active.contact.target_joint?"关节偏移（角色局部）":"目标局部锚点"}</legend><VectorFields label="目标锚点" value={active.contact.target_anchor} min={-100} max={100} change={target_anchor=>edit([{kind:"update_object",id:active.id,changes:{contact:{...active.contact!,target_anchor}}}])}/></fieldset>
        <p className="story-hint">区间内保持锚点一致。内置演员可挂接手脚，动作仍由现有骨骼系统驱动；不自动求抓握 IK。</p>
       </>}
      </details>
      <details className="story-object-settings"><summary>对象设置</summary>
       <div className="story-settings-fields">
        <label className="story-plain">名称<input aria-label="对象名称" key={active.name} defaultValue={active.name} maxLength={100} onBlur={e=>{if(e.target.value.trim())edit([{kind:"update_object",id:active.id,changes:{name:e.target.value.trim()}}]);}}/></label>
        <small className="story-id">ID: {active.id}</small>
        <fieldset disabled={!!active.span}><legend>{active.kind==="model"?"缩放倍率":"尺寸"}</legend><VectorFields label="尺寸" value={active.kind==="model"?pose.scale:active.scale} min={.05} max={40} change={scale=>active.kind==="model"?objectPoint(active.id,{scale}):edit([{kind:"update_object",id:active.id,changes:{scale}}])}/></fieldset>
        {active.model?<p className="story-hint" title={active.model.sha256}>原件：{active.model.resource_id} · {active.model.sha256.slice(0,8)}<br/>保留原始材质、原点与米制比例。</p>:<label className="story-plain">颜色<input type="color" value={active.color} onChange={e=>edit([{kind:"update_object",id:active.id,changes:{color:e.target.value}}])}/></label>}
        <button type="button" className="app-button story-remove" onClick={()=>{if(edit([{kind:"remove_object",id:active.id}]))setSelected(null);}}>移除对象</button>
       </div>
      </details>
     </div>:<div>
      <div className="story-entity"><span>视角</span><h3>镜头</h3></div>
      <fieldset><legend>相机位置</legend><VectorFields label="机位" value={sample.camera.position} change={position=>cameraPoint({position})}/></fieldset>
      <fieldset><legend>取景目标</legend><VectorFields label="目标" value={sample.camera.target} change={target=>cameraPoint({target})}/></fieldset>
      <Numeric label="视野角（°）" value={sample.camera.fov} min={15} max={85} step={1} change={fov=>cameraPoint({fov})}/>
      <div className="story-inspector-tools"><button type="button" className="app-button" disabled={rigidMode==="static"||rigidMode==="dynamic"||constrained} onClick={()=>{
       edit([{kind:"set_camera_key",key:{time:at,position:sample.camera.position,target:sample.camera.target,fov:sample.camera.fov}}]);
      }}>记录机位</button>
       <button type="button" className="app-button" disabled={!stage.camera.keys.some(k=>k.time===at)} onClick={()=>edit([{kind:"remove_camera_key",time:at}])}>移除当前点</button>
      </div>
     </div>}
     <details className="story-object-settings story-environment-settings"><summary>环境与灯光</summary>
      <div className="story-settings-fields">
       <div className="story-environment-colors">
        {([["floor_color","地面"],["background_color","背景"],["light_color","主光颜色"]] as const).map(([key,label])=>
         <label key={key} className="story-plain">{label}<input type="color" aria-label={label} value={environment[key]} onChange={e=>changeEnvironment({[key]:e.currentTarget.value})}/></label>)}
       </div>
       <Numeric label="主光强度" value={environment.light_intensity} min={0} max={8} change={v=>changeEnvironment({light_intensity:v})}/>
       <Numeric label="补光强度" value={environment.fill_intensity} min={0} max={8} change={v=>changeEnvironment({fill_intensity:v})}/>
       <fieldset><legend>主光位置</legend><VectorFields label="主光" value={environment.light_position} min={-32} minY={.5} max={32} change={v=>changeEnvironment({light_position:v})}/></fieldset>
      </div>
     </details>
    </fieldset>
   </aside>
  </div>
  {notice&&<p className="story-hint story-notice" role="status">{notice}</p>}
 </section>;
}
