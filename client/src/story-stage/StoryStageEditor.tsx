import {useEffect,useRef,useState} from "react";
import {api} from "../api";
import {copyText} from "../app/shared";
import {applyStoryStageOperations,createDemoStoryStage,createEmptyStoryStage,evaluateStoryStage,storyStageSchema,DEFAULT_STORY_STAGE_ENVIRONMENT,
 type StoryStage,type StoryStageEnvironment,type StoryStageObject,type StoryStageVector,type StoryStageOperation,type StoryStageKind,type StoryStageGesture,type StoryStageModel,storyStageModelSchema} from "../../../shared/story-stage";
import {useDesignResourceCatalog} from "../design-resource-catalog";
import {useLibraryFavorites} from "../library-favorites";
import {favoriteFirst} from "../../../shared/library-ranking.mjs";
import {findDesignResources,resourceInScope,isLocalModelFile} from "../../../shared/design-resources.mjs";
import {StoryViewport,type StoryViewportHandle} from "./StoryViewport";
import "./story-stage.css";

const labels:Record<StoryStageKind,string>={box:"方块",sphere:"球体",cylinder:"圆柱",cone:"圆锥",actor:"演员",model:"三维模型"};
const gestures:Record<StoryStageGesture,string>={idle:"站立",walk:"走路",wave:"招手"};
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
 const [error,setError]=useState(""),[notice,setNotice]=useState(""),[conflict,setConflict]=useState(false);
 const [history,setHistory]=useState<StoryStage[]>([]);
 const ticket=useRef(0), timing=useRef(0), importInput=useRef<HTMLInputElement>(null),viewportRef=useRef<StoryViewportHandle>(null);
 const sceneTools=useRef<HTMLDetailsElement>(null);
 const [modelPicker,setModelPicker]=useState(false),[modelQuery,setModelQuery]=useState(""),[modelLimit,setModelLimit]=useState(8);
 const modelCatalog=useDesignResourceCatalog(modelPicker),favorites=useLibraryFavorites(modelPicker);
 const modelRows=modelPicker?favoriteFirst(findDesignResources((modelCatalog.data?.resources??[]).filter(item=>resourceInScope(item,projectId)),modelQuery,"model"),item=>favorites.resources.has(item.id)):[];

 const stage=snapshot?.stage, at=seconds(time), sample=stage?evaluateStoryStage(stage,time):null;
 const active=stage?.objects.find(o=>o.id===selected);
 const pose=sample?.objects.find(o=>o.id===selected);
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
 function add(kind:StoryStageKind){
  if(!stage||play)return;
  if(kind==="model"){setModelPicker(value=>!value);return;}
  const count=stage.objects.length;
  const object:StoryStageObject={id:kind+"-"+crypto.randomUUID(),name:labels[kind]+" "+(stage.objects.filter(o=>o.kind===kind).length+1),kind,
   color:swatches[count%swatches.length]!,position:[(count%5-2)*.75,0,-Math.floor(count/5)*.7],rotation:[0,0,0],scale:[1,1,1],keys:[]};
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
  const ok=await copyText(`Forma 项目 ${projectId} 的剧情影棚，已保存 r${snapshot.revision}。\n${target}\n通过 node scripts/director.mjs call getStoryStage --json '{"project_id":${projectId}}' 读取完整场景。用 actions --name patchStoryStage 查看接口。按对象 ID 和秒数提交局部 operations，携带刚读到的 expected_revision；如果版本冲突，重读并对照目标对象，不覆盖人工改动。环境修改用 update_environment；它不改演员、走位和镜头。空白新场景可用 buildStoryStageEnvironment 一次搭好环境。只能写数据，不能在场景中执行脚本。`);
  setNotice(ok?"已复制给 AI 的接续指令。":"复制未成功，可导出场景 JSON。");
 }
 if(!stage||!snapshot||!sample)return <section aria-label="剧情影棚编辑器"><p role={error?"alert":"status"}>{error||"正在载入剧情影棚…"}</p>{error&&<button type="button" onClick={()=>void load(false)}>重试</button>}</section>;
 const blocked=play||pending;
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
   <div className="story-center">
    <div className="story-views">
     <div className="story-segmented" role="group" aria-label="视口模式">
      <button type="button" className="app-button" aria-pressed={view==="editor"} onClick={()=>setView("editor")}>排练视角</button>
      <button type="button" className="app-button" aria-pressed={view==="shot"} onClick={()=>setView("shot")}>镜头预览</button>
     </div>
     {view==="editor"&&<><div className="story-segmented story-gizmo" role="group" aria-label="三维操作">
       <button type="button" className="app-button" aria-pressed={effectiveTool==="translate"} onClick={()=>setTool("translate")}>移动</button>
       <button type="button" className="app-button" aria-pressed={effectiveTool==="rotate"} onClick={()=>setTool("rotate")}>旋转</button>
       {active?.kind==="model"&&<button type="button" className="app-button" aria-pressed={effectiveTool==="scale"} onClick={()=>setTool("scale")}>缩放</button>}
      </div>
      <button type="button" className="app-button story-adopt" disabled={blocked} onClick={()=>{
       const camera=viewportRef.current?.getInspectionCamera();
       if(!camera){setError("当前视角无法保存，请先打开三维视口。");return;}
       if(edit([{kind:"set_camera_key",key:{time:at,position:camera.position,target:camera.target}}])){
        setView("shot");setNotice("已把 "+display(at)+" 的排练视角存为镜头。");
       }
      }}>把当前视角存为机位</button></>}
    </div>
    <div className="story-shot" data-story-view={view}>
     <StoryViewport ref={viewportRef} stage={stage} time={time} view={view} selectedId={selected} onSelect={setSelected} tool={effectiveTool}
      onTransform={blocked?undefined:(id,p,final)=>{if(final)objectPoint(id,p);}}/>
    </div>
    <div className="story-timeline" aria-label="剧情时间轴">
     <div className="story-timeline-heading">
      <div className="story-track"><strong title={selectionLabel}>{selectionLabel}</strong><span>{currentPoint?"当前有记录":active?.kind==="actor"?"表演轨":active?"物体轨":"机位轨"}</span></div>
      {onDirectorReference&&<button type="button" className="app-button story-reference" disabled={!referenceReady}
       title={referenceReady?"引用当前对象或机位和时间":blocked?"暂停播放后引用":"先保存场景再引用"}
       onClick={()=>onDirectorReference({revision:snapshot.revision,time:at,...(active?{objectId:active.id}:{})})}>引用导演数据</button>}
     </div>
     <div className="story-time-row">
      <button type="button" className="app-button story-primary" onClick={()=>{if(play){setPlay(false);return;}timing.current=time>=stage.duration?0:time;if(time>=stage.duration)setTime(0);setPlay(true);}}>{play?"暂停":"播放"}</button>
      <input type="range" aria-label="播放位置（秒）" min="0" max={stage.duration} step=".01" value={time} onChange={e=>seek(e.currentTarget.valueAsNumber)}/>
      <output>{display(time)} / {display(stage.duration)}</output>
     </div>
     {points.length>0&&<div className="story-cues" aria-label="时间点">
      {points.map(k=><button key={k.time} type="button" className="app-button"
       aria-pressed={at===k.time} title={"cue" in k?String(k.cue??""):"镜头位置"} onClick={()=>seek(k.time)}>{display(k.time)}{"cue" in k&&typeof k.cue==="string"&&k.cue?" · "+k.cue:""}</button>)}
     </div>}
    </div>
    <p className="story-hint story-view-hint">{view==="editor"?"拖彩色轴摆位，拖空白处转视角；滚轮或双指缩放。":"正在看已编排的机位，不会跟随排练视角变化。"}</p>
   </div>
   <aside className="story-scene" aria-label="布景">
    <div className="story-title-bar"><strong>布景</strong><button type="button" className="app-button story-quiet" aria-pressed={!active&&view==="shot"} onClick={()=>{setSelected(null);setView("shot");}}>编辑机位</button></div>
    <ul className="story-object-list" aria-label="场景对象">
     {stage.objects.map(o=><li key={o.id}><button type="button" className="app-button" aria-pressed={selected===o.id}
      onClick={()=>setSelected(o.id)}><i style={{background:o.color}}/><span className="story-object-name">{o.name}</span><small>{labels[o.kind]}</small></button></li>)}
    </ul>
    {!stage.objects.length&&<p className="story-hint story-empty">添加道具或演员开始摆场。</p>}
    <fieldset className="story-add" aria-label="放入场景" disabled={blocked||stage.objects.length>=48}>
     <legend>添加到场景</legend>
     {(Object.keys(labels) as StoryStageKind[]).map(k=><button key={k} type="button" className="app-button" aria-expanded={k==="model"?modelPicker:undefined} aria-label={k==="model"?"三维模型":undefined} title={k==="model"?"从三维模型库添加":undefined} onClick={()=>add(k)}>{k==="model"?"模型":labels[k]}</button>)}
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
   <aside className="story-inspector" aria-label="场景属性">
    <div className="story-title-bar"><strong>属性</strong><time className="story-inspector-at">{display(at)}</time></div>
    <fieldset disabled={blocked} className="story-inspector-fields">
     {active&&pose?<div key={active.id}>
      <div className="story-entity"><span>{labels[active.kind]}</span><h3>{active.name}</h3></div>
      {active.kind==="actor"&&<><label className="story-plain">表演<select aria-label="表演" value={pose.gesture} onChange={e=>objectPoint(active.id,{gesture:e.target.value as StoryStageGesture})}>
       {Object.entries(gestures).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
       <button type="button" className="app-button" onClick={walk}>向前走两米</button></>}
      <label className="story-plain">表演提示<input key={active.id+":"+at} aria-label="表演提示" maxLength={160}
       defaultValue={active.keys.find(k=>k.time===at)?.cue??""} placeholder="如：推门前停顿，转身招手"
       onBlur={e=>{const cue=e.currentTarget.value.trim();if(cue||active.keys.some(k=>k.time===at&&k.cue))objectPoint(active.id,{cue});}}/></label>
      <div className="story-inspector-tools"><button type="button" className="app-button" onClick={()=>{
       edit([{kind:"set_object_key",id:active.id,key:{time:at,position:pose.position,rotation:pose.rotation,...(active.kind==="actor"?{gesture:pose.gesture}:active.kind==="model"?{scale:pose.scale}:{})}}]);
      }}>记录表演</button>
       <button type="button" className="app-button" disabled={!active.keys.some(k=>k.time===at)} onClick={()=>edit([{kind:"remove_object_key",id:active.id,time:at}])}>移除当前点</button>
      </div>
      <div className="story-transform">
       <fieldset><legend>世界位置</legend><VectorFields label="位置" value={pose.position} change={position=>objectPoint(active.id,{position})}/></fieldset>
       <fieldset><legend>朝向（°）</legend><VectorFields label="旋转" value={pose.rotation} min={-180} max={180} step={1} change={rotation=>objectPoint(active.id,{rotation})}/></fieldset>
      </div>
      <details className="story-object-settings"><summary>对象设置</summary>
       <div className="story-settings-fields">
        <label className="story-plain">名称<input aria-label="对象名称" key={active.name} defaultValue={active.name} maxLength={100} onBlur={e=>{if(e.target.value.trim())edit([{kind:"update_object",id:active.id,changes:{name:e.target.value.trim()}}]);}}/></label>
        <small className="story-id">ID: {active.id}</small>
        <fieldset><legend>{active.kind==="model"?"缩放倍率":"尺寸"}</legend><VectorFields label="尺寸" value={active.kind==="model"?pose.scale:active.scale} min={.05} max={40} change={scale=>active.kind==="model"?objectPoint(active.id,{scale}):edit([{kind:"update_object",id:active.id,changes:{scale}}])}/></fieldset>
        {active.model?<p className="story-hint" title={active.model.sha256}>原件：{active.model.resource_id} · {active.model.sha256.slice(0,8)}<br/>保留原始材质、原点与米制比例。</p>:<label className="story-plain">颜色<input type="color" value={active.color} onChange={e=>edit([{kind:"update_object",id:active.id,changes:{color:e.target.value}}])}/></label>}
        <button type="button" className="app-button story-remove" onClick={()=>{if(edit([{kind:"remove_object",id:active.id}]))setSelected(null);}}>移除对象</button>
       </div>
      </details>
     </div>:<div>
      <div className="story-entity"><span>视角</span><h3>镜头</h3></div>
      <fieldset><legend>相机位置</legend><VectorFields label="机位" value={sample.camera.position} change={position=>cameraPoint({position})}/></fieldset>
      <fieldset><legend>取景目标</legend><VectorFields label="目标" value={sample.camera.target} change={target=>cameraPoint({target})}/></fieldset>
      <Numeric label="视野角（°）" value={sample.camera.fov} min={15} max={85} step={1} change={fov=>cameraPoint({fov})}/>
      <div className="story-inspector-tools"><button type="button" className="app-button" onClick={()=>{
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
