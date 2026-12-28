import {DeliveryBoard} from "./DeliveryBoard";
import {connectedNodes,layoutTitles,layouts,suggestLayout,type Layout as PlanLayout} from "../../shared/collaboration";
import {TextTrial,TrialHistory} from "./CreativeTrials";
import {factorLabel} from "../../shared/creative-trial";
import { identifiers, labels, names as checkNames,verdict,type Detector } from "../../shared/review-learning";
import { useEffect,useId,useRef,useState,type ReactNode } from "react";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { api } from "./api";
import { phase,phases,roles,roleTitle,nodeSettings,type change,type BoardView,type Role,type Task } from "../../shared/collaboration";
import { effectiveStepStatus,type RunStep } from "../../shared/execution";
import "./collaboration.css";
import { apiFetch } from "./control-auth";

type Edit=z.infer<typeof change>;
type Settings=z.infer<typeof nodeSettings>;
const names={ready:"可开始",waiting:"等待上游",revision:"需修改",done:"已交稿",pending:"待开始",stale:"待复核"};
const statusLabel={pending:"待开始",running:"进行中",waiting:"等待中",completed:"已完成",failed:"遇阻"};
const symbols:Record<Role,string>={
  idea:"M9 17h6 M10 21h4 M9 14C9 12 5 11 5 7.5a7 7 0 1 1 14 0c0 3.5-4 4.5-4 6.5Z",
  director:"M3 9h18v11H3z M3 9 2 5l18-4 1 4z M6 4l4 3m3-4 4 3",
  art:"M12 3a9 9 0 0 0 0 18c4 0-2-6 3-6h3c6 0 4-12-6-12Z M7 11v.4m3-4v.4m5 0v.4m3 3v.4",
  motion:"m2 7 10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5",
  sound:"M2 10v4m4-8v12m4-16v20m4-15v10m4-13v16m4-11v6",
  review:"M8 5H4v16h16V5h-4 M8 3h8v4H8z M8 13l3 3 5-5",
  human:"M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 8 0 0 1 16 0Z",
};
function Icon({role}:{role:Role}){
  return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={symbols[role]}/></svg>;
}
const start=[1.6,26,47.5,73,90.5], end=[21.7,43.5,69,87,99];
const columns=[0,24,45.5,71,89,100];
type Props={id:number;runId?:number;steps?:RunStep[];video?:string|null;terminal?:boolean;onStep?:(key:string)=>void};
type Layout={x:number;right:number;y:number;task:Task};
function Plan({data,active,choose}:{data:BoardView;active:string;choose:(id:string)=>void}){
  const [zoom,setZoom]=useState(false);
  const uid=useId().replaceAll(":","");
  const connected=connectedNodes(data.board);
  const rows:Layout[]=[];
  const section:{top:number;label:string;kind:string}[]=[];
  let height=40,previous=-1;
  for(const task of data.board.nodes){
    const stage=phase[task.role];
    if(stage!==previous && stage!==4){
      section.push({top:height,label:["想象池","导演","制作","审查池"][stage]!,kind:task.role});
      height+=24;
    }
    previous=stage;
    rows.push({task,x:start[stage]!,right:end[stage]!,y:height+24});
    height+=48;
  }
  const links:ReactNode[]=[];
  for(const dest of rows){
    function link(id:string,back:boolean){
      const source=rows.find(r=>r.task.id===id);
      if(!source)return;
      const x=back?source.x:source.right,xx=back?dest.right:dest.x;
      const bend=back?x-1.05:xx-1.9;
      const d=back
        ? 'M'+x+' '+source.y+' H'+bend+' V'+(dest.y+22)+' H'+(xx-4)+' V'+(dest.y+20)
        : 'M'+x+' '+source.y+' H'+bend+' V'+dest.y+' H'+xx;
      const lit=dest.task.id===active||id===active;
      const kind=back?"back":source.task.role==="idea"?"idea":"send";
      links.push(<path key={id+'-'+dest.task.id+'-'+kind} d={d} stroke={back?"#d9642d":kind==="idea"?"#8867be":"#287b67"}
        opacity={lit||back?1:.57} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={lit||back?2:1.5}
        strokeDasharray={back?"5 4":undefined} markerEnd={'url(#'+uid+kind+')'}/>);
    }
    dest.task.inputs.forEach(id=>link(id,false));
    if(dest.task.request)link(dest.task.request.from,true);
  }
  return <>
    <div className="cg-zoom"><span>{zoom?"横向滑动查看任务":"点任务查看交接"}</span><button type="button" onClick={()=>setZoom(!zoom)}>{zoom?"显示全图":"放大甘特图"}</button></div>
    <div className="cg-canvas" data-zoom={zoom} role="region" aria-label="协作阶段图" tabIndex={0}>
    <div className="cg-inner" style={{height}}>
      <div className="cg-role cg-col" style={{top:0}}>创作者</div>
      <div className="cg-plot">
        {phases.map((s,i)=><div className="cg-stage" data-short={["构思","编排","制作","审查","确认"][i]} key={s} style={{left:columns[i]+"%",width:(columns[i+1]!-columns[i]!)+"%"}}><b>{s}</b></div>)}
      </div>
      {section.map(g=><div key={g.label} className="cg-strip" data-role={g.kind} style={{top:g.top}}><span>{g.label}</span></div>)}
      {rows.map(({task,y})=><div key={task.id} className="cg-line" style={{top:y-24}}>
        <div className="cg-role"><Icon role={task.role}/>{roleTitle[task.role]}{task.role==="idea"&&" "+String.fromCharCode(65+rows.filter(r=>r.task.role==="idea"&&r.y<y).length)}</div>
      </div>)}
      <div className="cg-plot">
        <svg width="100%" height={height} viewBox={'0 0 100 '+height} preserveAspectRatio="none" aria-hidden="true">
          <defs>{["idea","back","send"].map((t,i)=><marker id={uid+t} key={t} markerUnits="userSpaceOnUse" markerWidth="1.1" markerHeight="9" refX="1" refY="4.5" orient="0">
            <path d={i===1?"M0 9L.55 0L1.1 9Z":"M0 0L1.1 4.5L0 9Z"} fill={["#8867be","#d9642d","#287b67"][i]}/></marker>)}</defs>{links}
        </svg>
        {rows.map(({task,x,right,y})=>{
          const status=data.states.find(s=>s.id===task.id)!.status;
          const label=!connected.has(task.id)?"候选":task.role==="human"&&status==="done"?"已确认":names[status];
          return <button key={task.id} type="button" className="cg-task" data-role={task.role} data-id={task.id} data-state={status}
            style={{top:y-17,left:x+"%",width:(right-x)+"%"}} aria-pressed={active===task.id}
            title={task.title+" · "+label} aria-label={task.title+" · "+label} onClick={()=>choose(task.id)}>
            <span aria-hidden="true">{status==="done"?"✓":status==="revision"||status==="stale"?"!":status==="waiting"?"◌":"○"}</span><strong>{task.title}</strong>
          </button>;
        })}
      </div>
    </div>
  </div></>;
}

function ShotTrialProgress({runId}:{runId:number}){
  const jobs=useQuery({queryKey:["shot-jobs",runId],queryFn:()=>api.listShotTrials({run_id:runId}),
    refetchInterval:3000,refetchIntervalInBackground:false,retry:false});
  const rows=jobs.data?.jobs??[];
  if(!rows.length)return null;
  const names={queued:"等待",running:"运行中",ready:"验证完成",cancelled:"中断 / 取消，可续跑",failed:"失败，可重试"};
  const phase={rendering:"绘制",verifying:"逐帧核对",encoding:"编码",checkpoint:"已保存检查点"};
  return <section className="cg-history" aria-label="镜头试演进度"><p>镜头试演 · 只显示实际已验证候选，采用与关单另行记录</p>
    {rows.map(j=><div key={j.job_id} className="cg-goal"><strong>{j.execution.shot_change.scene_id} · {j.execution.shot_change.control}</strong>
      <span>{names[j.status]}{j.phase?" · "+phase[j.phase]:""}</span><small>{j.completed.length} / {j.total} 已核对{j.completed.some(c=>c.cache==="reused-verified")?" · 复用经核对缓存":""}</small></div>)}
  </section>;
}

function History({runId,steps=[],terminal,onStep}:Props){
  const leaves=steps.filter(s=>!steps.some(other=>other.parent_key===s.key));
  const times=leaves.map(s=>({s,start:s.started_at?Date.parse(s.started_at):null,
    stop:s.completed_at?Date.parse(s.completed_at):s.updated_at?Date.parse(s.updated_at):null}));
  const stamps=times.flatMap(t=>[t.start,t.stop]).filter((s):s is number=>s!==null&&Number.isFinite(s));
  const lo=Math.min(...stamps),hi=Math.max(...stamps);
  const clock=(at:number)=>new Date(at).toLocaleTimeString("zh-CN",{hour12:false});
  if(!leaves.length)return <><p className="cg-empty">这张执行单尚未拆分小目标。</p>{runId&&<ShotTrialProgress runId={runId}/>}</>;
  return <div className="cg-history"><p>执行单 #{runId} · 按开始至完成或最近回写时间绘制。点选任务查看记录。</p>
    {stamps.length>0&&<div className="cg-period"><span>{clock(lo)}</span><span>{clock(hi)}</span></div>}
    {times.map(({s,start,stop})=>{
      const state=effectiveStepStatus(s,steps);
      const valid=start!==null&&stop!==null&&stop>=start;
      const span=Math.max(hi-lo,1);
      return <button type="button" key={s.key} onClick={()=>onStep?.(s.key)} title={s.title+(valid?' · '+clock(start)+' – '+clock(stop):'')}>
        <strong>{s.title}</strong><span>{valid?<i data-status={state} style={{left:'min(calc(100% - 6px), '+(100*(start-lo)/span)+'%)',width:Math.max(0,(stop-start)/span*100)+'%'}}/>:"无时间记录"}</span>
        <small>{terminal&&state==="running"?"最后记录":statusLabel[state]}</small>
      </button>;
    })}{runId&&<ShotTrialProgress runId={runId}/>}</div>;
}

async function generate(project_id:number,node_id:string,token:string,signal:AbortSignal,localIdea=false){
  const response=await apiFetch("/api/collaboration-draft",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({project_id,node_id,token,...(localIdea&&{localIdea})}),signal:AbortSignal.any([signal,AbortSignal.timeout(50000)])});
  const body=await response.json();
  if(!body.ok||!body.data?.text)throw Error(body.error||body.data?.notice||"无法生成，可手写或复制交接内容。");
  return body.data.text as string;
}
function Toggle({label,value,onChange}:{label:string;value:boolean;onChange:(b:boolean)=>void}){
  return <label className="cg-toggle"><span>{label}</span><input type="checkbox" role="switch" checked={value} onChange={e=>onChange(e.target.checked)}/></label>;
}
type Write=(op:Edit,success?:(v:BoardView)=>void)=>void;
function Preview({video,runId}:{video:string;runId?:number}){
  const ref=useRef<HTMLVideoElement>(null);
  const [playing,setPlaying]=useState(false);
  const [error,setError]=useState(false);
  if(error)return <small>本批次视频暂不可预览</small>;
  return <figure>
    <video ref={ref} src={video} muted playsInline controls={playing} preload="metadata" aria-label="当前执行单预览"
      onError={()=>setError(true)} onEnded={()=>setPlaying(false)}
      onLoadedMetadata={e=>{const v=e.currentTarget;if(Number.isFinite(v.duration))v.currentTime=v.duration*.49;}}/>
    {!playing&&<button type="button" aria-label="播放当前执行单视频" onClick={async()=>{
      const v=ref.current;if(v){v.currentTime=0;try{await v.play();setPlaying(true);}catch{setError(true);}}
    }}>▶</button>}
    <figcaption>执行单 #{runId} · 成片预览</figcaption>
  </figure>;
}
function Inspector({data,n,write,pending,video,runId,dirty}:{data:BoardView;n:Task;write:Write;pending:boolean;video?:string|null;runId?:number;dirty:(b:boolean)=>void}){
  const client=useQueryClient();
  const id=data.project_id,rev=data.board.revision;
  const [edits,setEdits]=useState<{settings:Settings;rev:number}>();
  const [draft,setDraft]=useState<{text:string;token:string}>();
  const [notice,setNotice]=useState("");
  const [classification,setClassification]=useState<Detector|"auto"|"skip">("auto");
  const [feedback,setFeedback]=useState("");
  const [target,setTarget]=useState("");
  const [busy,setBusy]=useState(false);
  const [adopting,setAdopting]=useState(false);
  const abort=useRef<AbortController|null>(null);
  const state=data.states.find(s=>s.id===n.id)!.status;
  const inputs=data.board.nodes.filter(s=>phase[s.role]<phase[n.role]);
  const {title,instruction,inputs:received,include_goal,include_intent,include_references}=n;
  const config=edits?.settings??{model:n.model,adaptive:n.adaptive,title,instruction,inputs:received,include_goal,include_intent,include_references};
  const ctx=useQuery({queryKey:["node-handoff",id,n.id,rev,data.intent_revision,data.goal],
    queryFn:()=>api.getCollaborationContext({project_id:id,node_id:n.id})});
  const edit=(part:Partial<Settings>)=>setEdits({settings:{...config,...part},rev:edits?.rev??rev});
  const current=ctx.data;
  const blocked=adopting||pending||busy||!!edits||!current||!!current.waiting.length;
  const recipients=data.board.nodes.filter(s=>s.inputs.includes(n.id));
  const waiting=current?.waiting.map(k=>data.board.nodes.find(s=>s.id===k)?.title).join("、");
  const stale=draft && current && draft.token!==current.token;
  useEffect(()=>()=>abort.current?.abort(),[]);
  useEffect(()=>{dirty(!!(draft||edits||busy||feedback));return ()=>dirty(false);},[draft,edits,busy,feedback,dirty]);
  const [trial,setTrial]=useState<string>();
  async function start(explore=false){
    if(!current||blocked)return;
    const c=new AbortController();
    setBusy(true);setNotice("");abort.current=c;
    try{
      const text=await generate(id,n.id,current.token,c.signal,explore);
      if(!c.signal.aborted){setDraft({text,token:current.token});setNotice("已生成草稿，交稿后下游才能读取。");}
    }catch(e){if(!c.signal.aborted)setNotice((e as Error).message);}
    finally{setBusy(false);}
  }
  async function adopt(){
    if(!n.result)return;
    setAdopting(true);
    try{
      await api.saveProjectImagination({project_id:id,expected_revision:data.intent_revision,operation:"adopt",intent:n.result.text});
      await client.invalidateQueries();
      setNotice("已更新项目创作意图。旧执行单不变。");
    }catch(e){setNotice((e as Error).message);}
    finally{setAdopting(false);}
  }
  const learned=data.learned?.filter(s=>s.node===n.id)??[];
  const rechecks=data.rechecks?.filter(r=>n.role==="review"&&n.inputs.includes(r.target))??[];
  const activeVideo=video && video.startsWith(location.origin+"/") && n.role==="director";
  return <aside className="cg-panel" aria-label="协作节点详情">
    <div className="cg-title"><h3>{n.title}</h3><small>{n.role==="human"&&state==="done"?"已确认":names[state]}</small></div>
    {activeVideo && <Preview key={video} video={video} runId={runId}/>}
    {n.role==="director" && data.intent && <div className="cg-quote"><b>项目意图</b><p>{data.intent}</p></div>}
    {n.request && <p className="cg-warn">返工要求 · {n.request.note}</p>}
    {n.result && <details open={state==="stale"||state==="revision"}><summary>{state==="done"?"已交成果":"上次成果 · 待复核"}</summary><p>{n.result.text}</p></details>}
    {rechecks.length>0&&<section className="cg-learn" aria-label="返工复核">
      <h4>返工复核 · {rechecks.length}</h4>
      {rechecks.map(r=>{
        const item=data.board.nodes.find(t=>t.id===r.target)!;
        return <article key={r.target+r.id}>
          <b>{item.title} · {checkNames[r.id]}</b>
          <p>{r.question}</p>
          <small>{r.model||"通用"} · {r.ready?"仅按本次改动判断":"等待重新交稿"}</small>
          {r.ready&&<><details><summary>对照前后稿</summary>
            <small>原稿</small><p>{item.previous?.text}</p>
            <small>修改意见</small><p>{item.previous?.note}</p>
            <small>新稿</small><p>{item.result?.text}</p>
          </details>
          <div className="cg-votes">{verdict.options.map(outcome=><button key={outcome}
            disabled={pending||busy||!!edits||!!draft||(outcome==="helped"&&item.previous?.text===item.result?.text)}
            onClick={()=>write({kind:"assess",node_id:r.target,expected_revision:rev,source_revision:r.revision,
              model:r.model,detector:r.id,outcome},()=>setNotice("已记录复核 · "+labels[outcome]))}>{labels[outcome]}</button>)}</div></>}
        </article>;
      })}
    </section>}
    {!!current?.candidates?.length&&<details className="cg-learn">
      <summary>本地审查池 · {current.candidates.length} 项自查</summary>
      <small>先独立创作，再按需自查。{n.model||"通用"} · 不限制实现方式</small>
      {current.candidates.map(c=>{
        const stat=current.review_stats?.find(s=>s.id===c.id);
        return <article key={c.id}><b>{c.dimension}</b> · {current.context.review_checks?.some(q=>q.id===c.id)?"带入本次":"仅供复核"}<p>{c.question}</p>
          {state==="done"&&(n.result?.model??"")===(n.model??"")&&
            !learned.some(x=>x.detector===c.id&&x.model===(n.model??""))&&
            !data.rechecks?.some(x=>x.target===n.id&&x.id===c.id)&&
            <div className="cg-votes">{(["covered","irrelevant"] as const).map(outcome=>
              <button key={outcome} disabled={busy||pending||!!draft||!!edits}
                onClick={()=>write({kind:"discount",node_id:n.id,detector:c.id,expected_revision:rev,outcome},
                  ()=>setNotice("已降低同类提醒的优先级"))}>{labels[outcome]}</button>)}</div>}
          {stat&&<small>{stat.confirmed||stat.discounted||stat.annotations?
            "同类确认 "+stat.confirmed+" · 当前档案 "+stat.matched+" · 降权 "+stat.discounted+" · 问题批注 "+stat.annotations:"基础检查"}</small>}
        </article>;
      })}
    </details>}
    {learned.length>0&&<details className="cg-learn"><summary>本节点学习记录 · {learned.length}</summary>
      {learned.map(s=><article key={s.model+":"+s.detector}>
        <b>{checkNames[s.detector]} · {labels[s.outcome]}</b>
        <small>{s.model||"通用"}</small>
        <button disabled={busy||pending||!!draft||!!edits} onClick={()=>write({kind:"forget",node_id:n.id,model:s.model,
          detector:s.detector,expected_revision:rev},()=>setNotice("已撤销这条学习记录"))}>撤销学习</button>
      </article>)}
    </details>}
    {ctx.isError&&<p role="alert">{ctx.error.message}</p>}
    <fieldset disabled={busy||pending||!!draft}>
      <details className="cg-edit"><summary>编辑任务</summary>
        <label>名称<input maxLength={60} value={config.title} onChange={e=>edit({title:e.target.value})}/></label>
        {n.role!=="human"&&<label>模型标识<input maxLength={64} value={config.model??""}
          placeholder="留空使用通用档案" onChange={e=>edit({model:e.target.value})}/><small>仅区分学习记录，不切换模型。</small></label>}
        <label>任务要求<textarea rows={3} maxLength={1600} value={config.instruction} onChange={e=>edit({instruction:e.target.value})}/></label>
      </details>
      <h4>上下文</h4>
      {n.role!=="human"&&<>
        <Toggle label="按同类盲评调整" value={!!config.adaptive} onChange={v=>edit({adaptive:v})}/>
        {config.adaptive&&<small>允许按结果补入未勾选的可选参考、增减查漏或尝试局部想象。已选参考始终保留。{!config.model&&"请在编辑任务中填写模型标识。"}</small>}
        {n.model&&current?.trends&&<details className="cg-learn"><summary>同类盲评 · {n.model}</summary>
          <p>同题材、同角色的 AI 双稿，每项目取最近一次整体评价。至少 3 个项目、同向选择达 75% 才提示。</p>
          {current.trends.map(t=><article key={t.factor}><b>{factorLabel[t.factor]} · {{more:"偏向加入",less:"偏向省略",unknown:"尚无倾向"}[t.signal]}</b>
            <small>原稿 {t.base} · 加入后 {t.variant} · 平局 {t.tie} · 都不用 {t.neither}</small></article>)}
        </details>}
      </>}
      <Toggle label="原始需求" value={config.include_goal} onChange={v=>edit({include_goal:v})}/>
      <Toggle label="参考说明" value={config.include_references} onChange={v=>edit({include_references:v})}/>
      {data.intent && n.role!=="director"&&<Toggle label="项目意图" value={config.include_intent} onChange={v=>edit({include_intent:v})}/>}
      {inputs.length>0&&<details open={n.role==="director"}><summary>接收成果 · {config.inputs.length}</summary>
        {inputs.map(s=><Toggle key={s.id} label={s.title} value={config.inputs.includes(s.id)} onChange={v=>edit({inputs:v?[...config.inputs,s.id]:config.inputs.filter(k=>k!==s.id)})}/>)}
      </details>}
      <small>明确约束始终保留。{n.role==="idea"?"各分支独立。需要借鉴时才打开参考说明，明确要求始终保留。":"仅传递选中的交稿正文。"}</small>
      {edits&&<div className="cg-actions">
        <button className="cg-primary" disabled={!config.title.trim()} onClick={()=>write({kind:"configure",expected_revision:edits.rev,node_id:n.id,settings:config},()=>{setEdits(undefined);setNotice("设置已保存");})}>应用设置</button>
        <button onClick={()=>setEdits(undefined)}>撤销</button>
      </div>}
    </fieldset>
    {recipients.length>0&&<div className="cg-share"><h4>共享给</h4>{recipients.map(s=><span title={s.title} key={s.id}>{roleTitle[s.role]}</span>)}</div>}
    <details className="cg-context"><summary>查看实际交接</summary>
      {current&&<><pre>{JSON.stringify(current.context,null,2)}</pre>
        <button onClick={async()=>{try{await navigator.clipboard.writeText(JSON.stringify(current.context,null,2));setNotice("交接内容已复制");}catch{setNotice("请在交接内容中手动复制");}}}>复制交接</button></>}
    </details>
    {waiting&&<p className="cg-wait">等待 · {waiting}</p>}
    {n.role==="review"&&n.inputs.length>0&&<details><summary>定向返工</summary>
      <select aria-label="返工节点" value={target} onChange={e=>setTarget(e.target.value)}>
        <option value="">选择已交稿分支</option>
        {inputs.filter(s=>n.inputs.includes(s.id)&&data.states.find(v=>v.id===s.id)?.status==="done").map(s=><option key={s.id} value={s.id}>{s.title}</option>)}
      </select>
      <select aria-label="学习维度" value={classification} onChange={e=>setClassification(e.target.value as typeof classification)}>
        <option value="auto">从修改意见识别检查项</option>
        {identifiers.map(k=><option key={k} value={k}>{checkNames[k]}</option>)}
        <option value="skip">本次不学习</option>
      </select>
      <textarea aria-label="修改意见" maxLength={600} value={feedback} onChange={e=>setFeedback(e.target.value)}/>
      <button disabled={!feedback.trim()||!target||!!edits||busy||pending||!!draft} onClick={()=>write({kind:"request",expected_revision:rev,node_id:n.id,target,note:feedback,
        detectors:classification==="auto"?undefined:classification==="skip"?[]:[classification]},next=>{
          setTarget("");setFeedback("");setClassification("auto");
          const count=next.rechecks?.filter(r=>r.target===target).length;
          setNotice(count?"已发回修改 · "+count+" 项待复核":"已发回修改 · 未新增检查项");})}>发回修改</button>
    </details>}
    {draft&&<label>{n.role==="human"?"确认意见":"成果草稿"}<textarea aria-label="节点成果" maxLength={8000} rows={5} value={draft.text}
      onChange={e=>setDraft({...draft,text:e.target.value})}/></label>}
    {stale&&<p className="cg-warn">交接已变化，请先复制草稿，再根据最新内容重新提交。</p>}
    {trial&&<TextTrial project={id} node={n} token={trial} close={()=>setTrial(undefined)}
      adopt={text=>{setDraft({text,token:trial});setTrial(undefined);}}/>}
    <div className="cg-actions cg-final">
      {!draft&&!busy&&n.role!=="human"&&<>
        <button disabled={blocked} onClick={()=>void start(true)}>局部构思</button>
        <button disabled={blocked} onClick={()=>setTrial(current?.token)}>同题试演</button>
      </>}
      {!draft && n.role!=="human" && <button className="cg-primary" disabled={blocked&&!busy} onClick={()=>busy?abort.current?.abort():void start()}>{busy?"取消生成":"AI 起草"}</button>}
      {!draft&&<button disabled={blocked} onClick={()=>current&&setDraft({token:current.token,text:n.result?.text??""})}>{n.role==="human"?"填写确认意见":"手动填写"}</button>}
      {draft&&<><button className="cg-primary" disabled={blocked||!draft.text.trim()||stale}
        onClick={()=>write({kind:"submit",node_id:n.id,text:draft.text,token:draft.token},()=>{setDraft(undefined);setNotice("已保存本节点成果");})}>{n.role==="human"?"确认计划":"交稿"}</button>
        <button disabled={pending} onClick={()=>{setDraft(undefined);setNotice("");}}>放弃草稿</button></>}
      {n.role==="director" && state==="done" && n.result?.text!==data.intent && <button disabled={blocked||!!draft} onClick={()=>void adopt()}>采用为项目意图</button>}
      {n.id.startsWith("branch-")&&<button disabled={pending||busy||!!draft||!!edits} onClick={()=>{if(confirm("移除此分支和它的交稿？"))write({kind:"remove",expected_revision:rev,node_id:n.id});}}>移除分支</button>}
    </div>
    {notice&&<p role="status">{notice}</p>}
  </aside>;
}

function Branch({write,rev,pending}:{write:Write;rev:number;pending:boolean}){
  const [role,setRole]=useState<Role>("idea");
  const [title,setTitle]=useState("");
  return <form className="cg-add" onSubmit={event=>{event.preventDefault();if(title.trim()&&!pending)write({kind:"add",role,title,expected_revision:rev});}}>
    <select aria-label="分支角色" value={role} onChange={e=>setRole(e.target.value as Role)}>{roles.filter(r=>r!=="director"&&r!=="human").map(r=>
      <option value={r} key={r}>{roleTitle[r]}</option>)}</select>
    <input maxLength={60} aria-label="分支名称" placeholder="分支名称" value={title} onChange={e=>setTitle(e.target.value)} autoFocus/>
    <button className="cg-primary" disabled={pending||!title.trim()}>添加分支</button>
  </form>;
}
function Schedule({goal,save,pending}:{goal:string;save:(layout:PlanLayout,chapters:string[])=>void;pending:boolean}){
  const [layout,setLayout]=useState(()=>suggestLayout(goal));
  const [titles,setTitles]=useState("");
  const chapters=titles.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  return <details className="cg-schedule">
    <summary>排期 · {layoutTitles[suggestLayout(goal)]}</summary>
    <div className="cg-add">
      <select aria-label="选择协作排期" value={layout} onChange={e=>setLayout(e.target.value as PlanLayout)}>
        {layouts.map(l=><option key={l} value={l}>{layoutTitles[l]}</option>)}
      </select>
      {layout==="chapters"&&<textarea aria-label="章节标题" placeholder="每行一个章节标题，2 至 19 章" value={titles} onChange={e=>setTitles(e.target.value)}/>}
      <button className="cg-primary" disabled={pending||(layout==="chapters"&&(chapters.length<2||chapters.length>19||chapters.some(s=>s.length>60)))}
        onClick={()=>save(layout,chapters)}>采用排期</button>
      <small>开始交稿后可编辑分支，已保存的计划不会被自动替换。</small>
    </div>
  </details>;
}
export function Collaboration(props:Props){
  const {id,runId,video}=props;
  const client=useQueryClient();
  const [key,setKey]=useState("");
  const [adding,setAdding]=useState(false);
  const [showTrials,setShowTrials]=useState(false);
  const [history,setHistory]=useState(false);
  const [dirty,setDirty]=useState(false);
  const box=useRef<HTMLDivElement>(null);
  const query=useQuery({queryKey:["collaboration",id],queryFn:async()=>{
    const full=await api.getCollaborationBoard({project_id:id,view:"full"});
    if(!("board" in full))throw Error("请刷新协作计划");
    return full;
  },refetchInterval:15000});
  const mutation=useMutation({mutationFn:(change:Edit)=>api.changeCollaborationBoard({project_id:id,change}),
    onSuccess:next=>{client.setQueryData(["collaboration",id],next);void client.invalidateQueries({queryKey:["projects"]});},
    onError:()=>void query.refetch()});
  const data=query.data;
  useEffect(()=>{
    if(!data||key)return;
    const selected=connectedNodes(data.board);
    const active=data.states.filter(s=>selected.has(s.id));
    const initial=active.find(s=>s.status==="revision"||s.status==="stale")??active.find(s=>s.status==="ready");
    setKey(initial?.id??"direction");
  },[data,key]);
  if(!data)return <p role="status">{query.error?.message??"正在读取协作计划…"}</p>;
  const tasks=data.board.nodes;
  const connected=connectedNodes(data.board);
  const node=tasks.find(t=>t.id===key)??tasks[0]!;
  function canLeave(){return !mutation.isPending&&(!dirty||confirm("有尚未保存的内容，放弃并切换？"));}
  function choose(next:string){
    if(next!==node.id&&!canLeave())return;
    setKey(next);setAdding(false);mutation.reset();
    requestAnimationFrame(()=>{
      const panel=box.current?.querySelector<HTMLElement>("aside.cg-panel");
      if(panel&&box.current!.clientWidth<1080)panel.scrollIntoView({block:"start"});
    });
  }
  const write:Write=(op,cb)=>mutation.mutate(op,{onSuccess:next=>{
    if(op.kind==="plan"){setDirty(false);setKey(next.board.nodes[0]!.id);setAdding(false);}
    if(op.kind==="add"){setKey("branch-"+next.board.revision);setAdding(false);}
    if(op.kind==="remove")setKey(next.board.nodes.find(n=>n.role==="director")?.id??next.board.nodes[0]!.id);
    cb?.(next);
  }});
  return <section className="cg" aria-label="项目协作甘特图" ref={box}>
    <header className="cg-head">
      <div><h2>协同创作</h2><span>{data.name}</span></div>
      <nav aria-label="甘特图视图">
        <button aria-pressed={!history} onClick={()=>setHistory(false)}>协作计划</button>
        {runId&&<button aria-pressed={history} onClick={()=>{if(!history&&canLeave())setHistory(true);}}>执行记录</button>}
      </nav>
      <button className="cg-add-btn" onClick={()=>setShowTrials(true)}>对照记录</button>
      {showTrials&&<TrialHistory project={id} close={()=>setShowTrials(false)}/>}
      {!history&&<button className="cg-add-btn" disabled={mutation.isPending||tasks.length>=24} onClick={()=>{if(adding||canLeave())setAdding(!adding);}}>{adding?"取消添加":"＋ 新增分支"}</button>}
    </header>
    <DeliveryBoard id={id} runId={runId} revision={data.board.revision}/>
    {history&&runId?<History {...props}/>:<>
      {!data.board.revision&&<Schedule goal={data.goal} pending={mutation.isPending} save={(layout,chapters)=>{
        if(canLeave())write({kind:"plan",layout,expected_revision:0,...(layout==="chapters"&&{chapters})});
      }}/>}
      {adding&&<Branch write={write} rev={data.board.revision} pending={mutation.isPending}/>}
      <div className="cg-goal"><span>原始需求</span><strong title={data.goal}>{data.goal||"待填写项目目标"}</strong>
        <small>{data.board.revision===0?"建议计划 · 未启动":data.states.filter(t=>connected.has(t.id)&&t.status==="done").length+" / "+connected.size+" 已提交"+(tasks.length>connected.size?" · 候选 "+(tasks.length-connected.size):"")}</small></div>
      {!connected.has(node.id)&&<p className="cg-warn">候选分支。选中下游节点并勾选这份输入，才会纳入确认与交付。</p>}
      {mutation.error&&<p role="alert" className="cg-warn">{mutation.error.message}</p>}
      <div className="cg-main">
        <div className="cg-layout">
          <Plan data={data} active={node.id} choose={choose}/>
          <footer className="cg-legend"><span>⟶　共享成果</span><span>⇠　请求修改</span><span>○ 可开始　◌ 等待　✓ 已交稿　! 修改或复核</span></footer>
        </div>
        <Inspector key={node.id} n={node} data={data} write={write} dirty={setDirty} pending={mutation.isPending} runId={runId} video={video}/>
      </div>
    </>}
  </section>;
}
