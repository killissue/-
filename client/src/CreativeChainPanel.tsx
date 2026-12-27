import {useBatchAcceptance} from "./review/useBatchAcceptance";
import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {api,type ApiResponse} from "./api";
import {diffusionKeys,diffusionLabels} from "../../shared/creative-chain";
import {mediaFormat} from "../../shared/media";
import {acceptanceBlocker} from "./review/delivery-state";
import {mediaHref} from "./review/model";

type Run=ApiResponse<typeof api,"listRuns">["runs"][number];
const stateLabels={pending:"未记录",active:"进行中",done:"有完成证据",skipped:"明确跳过",broken:"有待处理问题"} as const;

export function CreativeChainPanel({projectId,runId}:{projectId:number;runId?:number}){
  const [open,setOpen]=useState(false);
  const draft=useQuery({queryKey:["project-diffusion",projectId],enabled:open&&!runId,queryFn:()=>api.getProjectDiffusion({project_id:projectId})});
  const report=useQuery({queryKey:["creative-chain",runId],enabled:open&&!!runId,queryFn:()=>api.getChainReport({run_id:runId!}),refetchInterval:open?15000:false});
  const data=report.data;
  const diffusion=data?.diffusion?.snapshot??draft.data?.snapshot;
  return <details className="dashboard-card chain-observation" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>功能链观察 · 需求与证据</summary>
    {!open?null:<>
      <p className="settings-note">这是已有记录的索引，不是新增制作程序。未记录不等于未思考；原创选择可没有旧经验来源。</p>
      {report.isError||draft.isError?<p role="alert" className="settings-error">读取功能链失败，请重试。</p>:null}
      {diffusion?<section><h3>需求扩散 {data?.diffusion?" · 冻结版":" · "+(draft.data?.stale_goal?"原目标已更新":draft.data?.status??"")}</h3>
        <div className="chain-six-grid">{diffusionKeys.map(key=><article key={key}><strong>{diffusionLabels[key]}</strong>
          <span>{diffusion.fields[key]?.status==="needs_you"?"待你定夺":diffusion.fields[key]?.status==="filled"?"已记录":"待定"}</span>
          <p>{diffusion.fields[key]?.value||"尚未记录"}</p></article>)}</div>
        {!!diffusion.constraints.length&&<p>明确约束：{diffusion.constraints.join("；")}</p>}
        {!!diffusion.open_questions.length&&<p>待定问题：{diffusion.open_questions.join("；")}</p>}
        {!!diffusion.keyword_checks.length&&<p>词表实查：{diffusion.keyword_checks.map(k=>k.term+" "+(k.total===0&&k.unavailable?"来源不可用":k.total+" 项")).join(" · ")}</p>}
      </section>:<p className="settings-note">未登记需求扩散，不影响原有创作流程。</p>}
      {data&&<section><h3>{data.summary}</h3>
        <ol className="chain-nine">{data.rings.map(r=><li key={r.ring} data-state={r.state}>
          <strong>{r.label}</strong><span>{stateLabels[r.state]}</span><small>{r.observed.count} 条实况记录 · {r.expansion_count} 项决定 · {r.support_rate===null?"无来源率":Math.round(r.support_rate*100)+"% 可核查目录来源"}</small>
          <details><summary>来源和决定</summary><p>{r.observed.note}</p>
            {r.declared_state&&<p>AI 登记：{stateLabels[r.declared_state]}{r.state_note&&" · "+r.state_note}</p>}
            {r.observed.evidence.map((v,i)=><p key={i}>{v}</p>)}
            {r.expansions.map((e,i)=><p key={i}>{e.support==="green"?"✓ 已有可核查线索":"◇ 原创／未核实"}：{e.item} · {e.reason}{e.source&&" · "+e.source.kind+":"+e.source.ref}</p>)}
          </details>
        </li>)}</ol>
        {!!data.gaps.length&&<p>待核对：{data.gaps.map(g=>g.note).join("；")}</p>}
        {data.zero_expansion_history?.map(z=><p key={z.ring}>拓展提示：{data.rings.find(r=>r.ring===z.ring)?.label} · {z.count} 个作品：{z.note}</p>)}
        {data.repeated_style&&<p>风格提示：{data.repeated_style.note}（{data.repeated_style.count} 个作品）</p>}
      </section>}
    </>}
  </details>;
}

function eligible(run:Run){
  const b=run.batches.at(-1);
  const videos=b?.outputs.filter(o=>mediaFormat(o.ref)?.kind==="video"&&mediaFormat(o.ref)?.preview)??[];
  if(!b||videos.length!==1||acceptanceBlocker(run,b))return null;
  return {run,b,video:videos[0]!};
}
export function TodayWorkspace({runs,onProject,onRun}:{runs:Run[];onProject:(id:number)=>void;onRun:(id:number,batchId?:string)=>void}){
  const [mode,setMode]=useState<"all"|"write"|"review"|"confirm"|null>(null);
  const open=mode!==null&&mode!=="write";
  const [goal,setGoal]=useState(""),[error,setError]=useState("");
  const qc=useQueryClient();
  const create=useMutation({mutationFn:()=>api.createProject({goal,keyword_hints:false}),onSuccess:r=>{setGoal("");setError("");void qc.invalidateQueries();onProject(r.id);},
    onError:e=>setError(e.message)});
  const accept=useBatchAcceptance(()=>setError(""),e=>setError(e.message));
  const ordinary=runs.filter(r=>r.purpose==="production"&&r.run_intent!=="pretrain");
  const details=useQuery({queryKey:["runs","today-review-queue",ordinary.map(r=>r.id).join(",")],enabled:open,refetchInterval:open?15000:false,
    queryFn:async()=>{
      const allowed=new Set(ordinary.map(r=>r.id));
      const tasks=(await api.listHumanTasks({})).tasks.filter(t=>t.kind==="batch"&&allowed.has(t.run_id)).slice(-4).reverse();
      const result=await Promise.allSettled(tasks.map(t=>api.listRuns({run_id:t.run_id})));
      return {runs:result.flatMap(x=>x.status==="fulfilled"?x.value.runs:[]),partial:result.some(x=>x.status==="rejected")};
    }});
  const reviewRuns=[...new Map([...ordinary.filter(r=>r.batches.length),...(details.data?.runs??[])].map(r=>[r.id,r])).values()];
  const active=ordinary.filter(r=>["pending","claimed","running"].includes(r.status)).slice(0,5);
  const review=reviewRuns.flatMap(r=>{const x=eligible(r);return x?[x]:[]}).slice(0,3);
  const drafts=reviewRuns.filter(r=>!eligible(r)&&r.batches.length&&!r.batches.at(-1)?.reviewed_at).slice(0,3);
  return <section className="dashboard-card chain-today" aria-label="今天">
    <button type="button" className="today-heading" aria-expanded={mode==="all"} onClick={()=>setMode(mode==="all"?null:"all")}>
      <strong>今天 · 创作与审片</strong><span>{mode==="all"?"收起":"展开全部"}</span>
    </button>
    <div className="today-actions">
      {([["write","写想法"],["review","审片批注"],["confirm","行 / 不行"]] as const).map(([key,label])=>
        <button type="button" className="app-button" key={key} aria-expanded={mode===key||mode==="all"}
          onClick={()=>setMode(mode===key?null:key)}>{label}</button>)}
    </div>
    {(mode==="write"||mode==="all")&&<form onSubmit={e=>{e.preventDefault();if(goal.trim()&&!create.isPending)create.mutate();}}>
      <label>写一个想法<textarea value={goal} onChange={e=>setGoal(e.target.value)} placeholder="一句话就可以开始" rows={3}/></label>
      <button className="app-button" disabled={!goal.trim()||create.isPending}>创建项目</button>
    </form>}
    {error&&<p role="alert" className="settings-error">{error}</p>}
    {open&&<>
      <h3>{mode==="confirm"?"待确认的交付 · 说行或不行":"待审片"}</h3>
      {details.isPending&&<p role="status">正在核对交付批次…</p>}
      {(details.isError||details.data?.partial)&&<p role="alert">部分交付读取失败。<button className="app-button" onClick={()=>void details.refetch()}>重试</button></p>}
      {review.map(({run,b,video})=><article key={run.id+":"+b.id} className="today-review">
        <h4>{run.project_name} · {run.title}</h4>
        <p>执行单 #{run.id} · 批次 {b.id} · {video.label}</p>
        <video controls playsInline preload="none" src={mediaHref(video.ref,window.location.origin)??undefined}/>
        {mode!=="review"&&<details>
          <summary>确认这一批</summary>
          <p>验收「{run.project_name}」执行单 #{run.id} 的批次 {b.id}，请先核对视频和交付内容。</p>
          <button className="app-button" disabled={accept.pending||!details.isSuccess||!details.data.runs.some(r=>r.id===run.id&&r.batches.at(-1)?.id===b.id)}
            onClick={()=>accept.submit(run.id,b.id)}>行 · 验收本批</button>
        </details>}
        <button className="app-button" onClick={()=>onRun(run.id,b.id)}>定位批注</button>
      </article>)}
      {drafts.map(r=><p key={r.id}><button className="app-button" onClick={()=>onRun(r.id,r.batches.at(-1)?.id)}>
        {r.project_name} · {r.title} · #{r.id} · {r.batches.at(-1)?.id}</button> {acceptanceBlocker(r,r.batches.at(-1)!)??"请在审片页核对交付内容"}。</p>)}
      {!review.length&&!drafts.length&&details.isSuccess&&!details.data.partial&&<p>{mode==="confirm"?"暂无待确认的交付。":"暂无待审片。"}</p>}
      {mode!=="confirm"&&<>
        <h3>进行中的制作</h3>
        {active.length?active.map(r=><p key={r.id}><button className="app-button" type="button" onClick={()=>onRun(r.id)}>
          {r.project_name} · {r.title} · #{r.id}</button> · {r.workflow?.label??r.status}</p>):<p>暂无记录</p>}
      </>}
    </>}
  </section>;
}
