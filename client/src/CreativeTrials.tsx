import {useEffect,useRef,useState,type ReactNode} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {api} from "./api";
import {factor,factorLabel,preferenceLabel,criterionLabel,type Factor,type Preference,type TrialRow} from "../../shared/creative-trial";
import type {Task} from "../../shared/collaboration";
import "./creative-trials.css";

type Source=Parameters<typeof api.recordCreativeTrial>[0]["source"];
type Criterion=TrialRow["criterion"];
type Plan={key:string;token:string;base:string;variant:string};
type Document={text:string;proof?:string;ms:number};
const flip=()=>crypto.getRandomValues(new Uint8Array(1))[0]!%2===1;
async function prepare(project_id:number,node_id:string,kind:Factor){
  const side=(side:"base"|"variant")=>api.getCollaborationContext({project_id,node_id,trial:{factor:kind,side}});
  const [a,b]=await Promise.all([side("base"),side("variant")]);
  if(!a.trial_key||a.trial_key!==b.trial_key||a.token!==b.token)throw Error("交接已变化，请重新打开");
  return {key:a.trial_key,token:a.token,base:JSON.stringify(a.context,null,2),variant:JSON.stringify(b.context,null,2)};
}
export async function generateTrial(project_id:number,node_id:string,kind:Factor,plan:Plan,side:"base"|"variant",signal:AbortSignal):Promise<Document>{
  const start=performance.now();
  const r=await fetch("/api/collaboration-draft",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({project_id,node_id,token:plan.token,trial_key:plan.key,trial:{factor:kind,side}}),
    signal:AbortSignal.any([signal,AbortSignal.timeout(50000)])});
  const result=await r.json();
  if(!result.ok||!result.data?.text||!result.data.proof)throw Error(result.error||result.data?.notice||"起草失败，可改用手动对照");
  return {text:result.data.text,proof:result.data.proof,ms:Math.round(performance.now()-start)};
}
function Modal({children,close,title}:{children:ReactNode;close:()=>void;title:string}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
  return <dialog ref={ref} aria-label={title} className="ft" onCancel={e=>{e.preventDefault();close();}}
    onKeyDown={e=>e.stopPropagation()}>
    <header><strong>{title}</strong><button type="button" onClick={close}>关闭</button></header>{children}
  </dialog>;
}
export function TrialReview({project,initial,source,display,close,adopt}:{project:number;initial:TrialRow["factor"];source:Source;
  display:(swapped:boolean)=>ReactNode;close:()=>void;adopt?:(side:"base"|"variant")=>void}){
  const [swap]=useState(flip);
  const [kind,setKind]=useState(initial);
  const [criterion,setCriterion]=useState<Criterion>("quality");
  const [reason,setReason]=useState("");
  const [error,setError]=useState("");
  const [pending,setPending]=useState(false);
  const [saved,setSaved]=useState<TrialRow>();
  const client=useQueryClient();
  async function vote(preference:Preference){
    setPending(true);setError("");
    try{
      const row=await api.recordCreativeTrial({project_id:project,source,vote:{preference,factor:kind,criterion,reason}});
      setSaved(row);
      void client.invalidateQueries({queryKey:["node-handoff"]});
      void client.invalidateQueries({queryKey:["creative-trials"]});
    }catch(e){setError((e as Error).message);}finally{setPending(false);}
  }
  return <Modal title={source.type==="video"?"片段盲评":"方案盲评"} close={()=>{if(!pending)close();}}>
    <p>{source.type==="video"?"只比较同一段画面，未播放音轨。":"两版保留相同任务和明确要求。"}顺序已随机，提交后揭晓。</p>
    <div className="ft-row">
      {source.type==="video"&&<label>版本差异 <select value={kind} disabled={pending||!!saved} onChange={e=>setKind(e.target.value as TrialRow["factor"])}>
          {Object.entries(factorLabel).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>}
      <label>比较目标 <select disabled={pending||!!saved} value={criterion} onChange={e=>setCriterion(e.target.value as Criterion)}>
        {Object.entries(criterionLabel).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
    </div>
    {display(swap)}
    {!saved?<><input className="ft-reason" aria-label="选择理由" placeholder="可选，记录差异或损失" maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/>
      <div className="ft-row">{(["A 更好","B 更好","平局","都不用"]).map((name,i)=><button key={name} type="button" disabled={pending}
        onClick={()=>void vote(([swap?"variant":"base",swap?"base":"variant","tie","neither"] as const)[i]!)}>{name}</button>)}</div></>:
      <><p role="status">已记录 · {preferenceLabel[saved.preference]}。{swap?"B":"A"} 为原方案，{swap?"A":"B"} {kind==="version"?"为修改版":"加入"+factorLabel[kind]}。</p>
        {adopt&&<div className="ft-row"><button onClick={()=>adopt(swap?"variant":"base")}>取 A 为草稿</button>
          <button onClick={()=>adopt(swap?"base":"variant")}>取 B 为草稿</button></div>}</>}
    {error&&<p role="alert">{error}</p>}
  </Modal>;
}
function Factors({value,set,disabled}:{value:Factor;set:(v:Factor)=>void;disabled?:boolean}){
  return <select aria-label="对照因素" value={value} disabled={disabled} onChange={e=>set(e.target.value as Factor)}>
    {factor.options.map(k=><option key={k} value={k}>{factorLabel[k]}</option>)}</select>;
}
export function TextTrial({project,node,token,adopt,close}:{project:number;node:Task;token:string;adopt:(text:string)=>void;close:()=>void}){
  const [kind,setKind]=useState<Factor>("explore");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState("");
  const [pair,setPair]=useState<Extract<Source,{type:"text"}>>();
  const [baseline,setBaseline]=useState(""),[variant,setVariant]=useState("");
  const controller=useRef<AbortController|null>(null);
  const plan=useQuery({queryKey:["node-handoff",project,node.id,"trial",kind,token],queryFn:()=>prepare(project,node.id,kind),retry:false});
  useEffect(()=>()=>controller.current?.abort(),[]);
  function quit(){controller.current?.abort();close();}
  async function start(manual:boolean){
    const p=plan.data;
    if(!p||p.token!==token){setError("交接已更新，请刷新");return;}
    setError("");
    const source={type:"text" as const,key:p.key,node:node.id};
    if(manual){setPair({...source,base:baseline,variant});return;}
    const c=new AbortController();controller.current=c;
    try{
      const first=flip()?"base":"variant";
      setBusy("独立起草 1 / 2");
      const a=await generateTrial(project,node.id,kind,p,first,c.signal);
      setBusy("独立起草 2 / 2");
      const b=await generateTrial(project,node.id,kind,p,first==="base"?"variant":"base",c.signal);
      const [x,y]=first==="base"?[a,b]:[b,a];
      if(!c.signal.aborted)setPair({...source,base:x.text,variant:y.text,proofs:[x.proof!,y.proof!],timings:[x.ms,y.ms]});
    }catch(e){if(!c.signal.aborted)setError((e as Error).message);}finally{setBusy("");}
  }
  if(pair)return <TrialReview project={project} initial={kind} source={pair} close={quit}
    adopt={side=>adopt(pair[side])} display={swap=><div className="ft-pair">
      {(swap?[pair.variant,pair.base]:[pair.base,pair.variant]).map((text,i)=>
        <article key={i}><b>{i?"B":"A"}</b><p>{text}</p></article>)}
    </div>}/>;
  return <Modal title={"同题试演 · "+node.title} close={quit}>
    <p>保留明确要求和选中的交稿。原方案不带可选参考与查漏提示，另一版只增加下方一项。</p>
    <div className="ft-row"><Factors value={kind} disabled={!!busy} set={k=>{setKind(k);setBaseline("");setVariant("");setError("");}}/>
      <button type="button" className="ft-solid" disabled={!plan.data||!!busy} onClick={()=>void start(false)}>{busy||"AI 分别起草两版"}</button></div>
    <p>使用当前文字模型，独立调用两次，不会自动交稿。关闭可停止生成。</p>
    {plan.isError&&<p role="alert">{plan.error.message}</p>}
    {plan.data&&<details><summary>查看交接或填入外部稿件</summary>
      <p>外部稿仅记录偏好，不参与自动调整。</p>
      {(["base","variant"] as const).map(k=><label key={k}>{k==="base"?"原方案":"干预版"}
        <pre>{plan.data[k]}</pre><textarea disabled={!!busy} aria-label={k==="base"?"原方案正文":"干预版正文"} rows={3} maxLength={8000}
          value={k==="base"?baseline:variant} onChange={e=>k==="base"?setBaseline(e.target.value):setVariant(e.target.value)}/></label>)}
      <button type="button" disabled={!!busy||!baseline.trim()||!variant.trim()} onClick={()=>void start(true)}>手动稿盲评</button>
    </details>}
    {error&&<p role="alert">{error}</p>}
  </Modal>;
}
export function TrialHistory({project,close}:{project:number;close:()=>void}){
  const client=useQueryClient();
  const query=useQuery({queryKey:["creative-trials",project],queryFn:()=>api.listCreativeTrials({project_id:project})});
  const [error,setError]=useState("");
  return <Modal title="对照记录" close={close}>
    <p>本项目的人工偏好。手动稿、视频和非整体表现的评价仅用于复盘。</p>
    {query.isLoading&&<p>正在读取…</p>}
    {(error||query.error)&&<p role="alert">{error||query.error?.message}</p>}
    {!query.data?.items.length&&<p>尚无对照。选择已就绪的节点，打开「同题试演」。</p>}
    {query.data?.items.map(r=><article key={r.id}><b>{factorLabel[r.factor]} · {criterionLabel[r.criterion]} · {preferenceLabel[r.preference]}</b>
      <p>{r.clip?"视频 #"+r.clip.run_id+" · "+r.clip.start+"–"+(r.clip.end-1)+" 帧":(r.source==="draft"?"AI 双稿":"手动稿")+" · "+r.node}
        {" · "}{r.model||"未指定模型"} · {new Date(r.at).toLocaleString()}</p>
      {r.base_ms!==undefined&&<p>原稿 {Math.round(r.base_ms/100)/10} 秒 · 干预稿 {Math.round(r.variant_ms!/100)/10} 秒</p>}
      {r.reason&&<p>{r.reason}</p>}
      <button onClick={async()=>{
        try{await api.removeCreativeTrial({project_id:project,id:r.id});await query.refetch();
          await client.invalidateQueries({queryKey:["node-handoff"]});}
        catch(e){setError((e as Error).message);}
      }}>撤销这次评价</button></article>)}
  </Modal>;
}
