import {useEffect,useRef,useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {preprocessCandidateSchema,type PreprocessCandidate,type PreprocessRequest} from "../../shared/semantic-preprocess";
import type {PreprocessStage} from "../../shared/skill-kind";
import type {DesignView} from "../../shared/design-space";
import "./semantic-preprocess.css";
import { apiFetch } from "./control-auth";

const label={graph:"关系图谱预处理",progression:"剧情推进预处理"};
const targetLabel={node:"节点",edge:"关系",object:"对象",event:"事件"};
const relationLabel={in_front:"在前",occludes:"遮挡",before:"先于",looks_at:"看向",part_of:"属于",bound_to:"绑定到"};
function download(value:unknown,name:string){
 const link=document.createElement("a");
 const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
 link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function request(data:PreprocessRequest,signal:AbortSignal){
 const r=await apiFetch("/api/semantic-preprocess",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data),signal});
 const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error??"预处理未完成，原项目没有改动");
 return j.data as {context?:unknown;candidate?:PreprocessCandidate;view?:DesignView};
}

export function SemanticPreprocessPanel({projectId,versionId,stage,disabled=false,graphCurrent=false}:{
 projectId:number;versionId?:number;stage:PreprocessStage;disabled?:boolean;graphCurrent?:boolean;
}){
 const client=useQueryClient(),file=useRef<HTMLInputElement>(null),req=useRef<AbortController|null>(null);
 const [useGraph,setUseGraph]=useState(graphCurrent),[candidate,setCandidate]=useState<PreprocessCandidate|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 useEffect(()=>{req.current?.abort();setCandidate(null);setUseGraph(graphCurrent);setBusy(false);setError("");setNotice("");return ()=>req.current?.abort()},[projectId,versionId,stage,graphCurrent]);
 const source={stage,project_id:projectId,...(versionId?{version_id:versionId}:{}),use_graph:stage==="progression"&&useGraph};
 async function run(body:PreprocessRequest,mode:"context"|"candidate"|"apply"){
  if(busy||disabled)return;
  setBusy(true);setError("");setNotice("");
  const controller=new AbortController();req.current=controller;
  const timer=setTimeout(()=>controller.abort(),55000);
  try{
   const reply=await request(body,controller.signal);if(controller.signal.aborted)return;
   if(mode==="context"){if(!reply.context)throw Error("未返回上下文");download(reply.context,"forma-"+stage+"-context.json");setNotice("已导出上下文；可交给外部 AI 生成候选。")}
   else if(mode==="candidate"){const c=preprocessCandidateSchema.parse(reply.candidate);
    if(c.stage!==stage||c.basis.project_id!==projectId||(versionId&&c.basis.version_id!==versionId))throw Error("候选不属于当前项目、文稿或阶段");
    setCandidate(c);setNotice("候选校验通过，尚未写入项目。");
   }else{
    if(!reply.view)throw Error("未返回保存修订");
    client.setQueryData<DesignView>(["design-space",projectId],old=>old&&old.revision>reply.view!.revision?old:reply.view!);
    void client.invalidateQueries({queryKey:["script-relation-graph",projectId]});
    void client.invalidateQueries({queryKey:["design-revisions",projectId]});
    void client.invalidateQueries({queryKey:["design-space",projectId]});
    setCandidate(null);setNotice("已确认并保存原生修订。");
   }
  }catch(e){if(!controller.signal.aborted||req.current===controller)setError(e instanceof Error?e.message:"预处理失败")}
  finally{clearTimeout(timer);if(req.current===controller){req.current=null;setBusy(false)}}
 }
 async function loadCandidate(f:File){
  try{
   if(f.size>512*1024)throw Error("候选文件超过 512 KiB");
   const c=preprocessCandidateSchema.parse(JSON.parse(await f.text()));
   if(c.stage!==stage||c.basis.project_id!==projectId||(versionId&&c.basis.version_id!==versionId))throw Error("候选不属于当前项目、文稿或阶段");
   await run({op:"validate",candidate:c},"candidate");
  }catch(e){setError(e instanceof Error?e.message.slice(0,700):"候选文件无效")}
 }
 const names=new Map(candidate?.stage==="graph"?candidate.graph.nodes.map(n=>[n.id,n.label]):candidate?.stage==="progression"?candidate.track.track.objects.map(n=>[n.id,n.label]):[]);
 const assumptions=candidate?.claims.filter(c=>c.source==="assumption")??[];
 return <details className="semantic-preprocess" aria-label={label[stage]}>
  <summary>{label[stage]} · Skill</summary>
  <p>{stage==="graph"?"识别对象与关系；不需要镜头或事件轨。":"从原文与已保存镜头时钟提出事件；可独立使用或沿用当前图谱。"}</p>
  {stage==="progression"&&<label className="semantic-preprocess-check"><input type="checkbox" checked={useGraph} disabled={!graphCurrent||busy||disabled} onChange={e=>{setUseGraph(e.target.checked);setCandidate(null);setNotice("");}}/>沿用当前关系图谱{!graphCurrent?"（当前无有效图谱）":""}</label>}
  <div className="semantic-preprocess-actions">
   <button type="button" className="app-button" disabled={disabled||busy} onClick={()=>void run({op:"generate",...source},"candidate")}>{busy?"处理中…":"AI 生成候选"}</button>
   <button type="button" className="app-button" disabled={disabled||busy} onClick={()=>void run({op:"context",...source},"context")}>导出 AI 上下文</button>
   <button type="button" className="app-button" disabled={disabled||busy} onClick={()=>file.current?.click()}>导入候选</button>
   <input ref={file} hidden type="file" aria-label={label[stage]+"候选 JSON"} accept=".json,application/json" onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value="";if(f)void loadCandidate(f)}}/>
  </div>
  {error&&<p role="alert" className="semantic-preprocess-error">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {candidate&&<section aria-label="预处理候选" className="semantic-preprocess-preview">
   <h5>候选 · 原项目尚未修改</h5>
   <p>文稿 v{candidate.basis.script_version} / 设计 r{candidate.basis.design_revision} · {candidate.stage==="graph"?candidate.graph.nodes.length+" 节点 / "+candidate.graph.edges.length+" 关系":candidate.track.track.events.length+" 事件 / "+candidate.track.track.objects.length+" 对象"} · {assumptions.length} 项待确认假设</p>
   {assumptions.length>0&&<div className="semantic-preprocess-warning"><b>待确认假设</b><ul>{assumptions.map(c=><li key={c.target+":"+c.id}>{targetLabel[c.target]} · {c.note}</li>)}</ul></div>}
   <ol className="semantic-preprocess-list">{candidate.stage==="graph"?candidate.graph.edges.map(e=><li key={e.id}>{names.get(e.from)} → {names.get(e.to)} <small>{relationLabel[e.kind]}{e.note? " · "+e.note:""}</small></li>):candidate.track.track.events.map(e=><li key={e.id}>F{e.frame} · {e.label}<small>{e.after.length?"前置 "+e.after.map(id=>candidate.track.track.events.find(x=>x.id===id)?.label??id).join("、"):""}</small></li>)}</ol>
   <details className="semantic-preprocess-evidence"><summary>所有依据与假设（{candidate.claims.length}）</summary>
    <ul>{candidate.claims.map(c=><li key={c.target+":"+c.id}><b>{c.source==="text"?"原文线索":"待确认假设"} · {targetLabel[c.target]} {c.id}</b>{c.quote&&<q>{c.quote}</q>}<small>{c.note}</small></li>)}</ul>
   </details>
   {assumptions.length>0&&<p className="semantic-preprocess-warning">确认即采用以上候选及所列假设。来源说明可下载保留；项目仍使用原生图谱或事件轨结构。</p>}
   <div className="semantic-preprocess-actions">
    <button type="button" className="app-button" disabled={disabled||busy} onClick={()=>void run({op:"apply",candidate,confirm:true},"apply")}>确认应用候选</button>
    <button type="button" className="app-button" disabled={busy} onClick={()=>download(candidate,"forma-"+stage+"-candidate.json")}>下载候选及依据</button>
    <button type="button" className="app-button" disabled={busy} onClick={()=>{setCandidate(null);setNotice("已放弃候选，原项目未修改。");}}>放弃候选</button>
   </div>
  </section>}
 </details>;
}
