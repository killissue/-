import { mandatory, advice, freedom } from "../../shared/creative-guidance.mjs";
import {useQuery} from "@tanstack/react-query";
import {api} from "./api";
import {categories,categoryLabels,type Category,type ProductionHandoff} from "../../shared/production-handoff";
import "./delivery.css";

const labels={pending:"待举证",pass:"有通过证据",manual:"待人工核对",fail:"未通过"};
function Warning({plan}:{plan?:ProductionHandoff}){
  return plan?.awaiting_confirmation?<p className="delivery-alert">协作方案尚未确认，草稿不会进入本单。</p>:null;
}
export function DeliveryPreview({plan,base,choose}:{plan:ProductionHandoff;base?:ProductionHandoff;choose:(id:string,c:Category)=>void}){
  const selected=plan.items.filter(i=>i.source==="node");
  if(!plan.items.length)return <Warning plan={plan}/>;
  return <>
    <Warning plan={plan}/>
    <details className="delivery-panel">
      <summary>制作交接 · {selected.length} 份已确认成果 · {plan.items.filter(i=>i.category==="required").length} 项必验</summary>
      <p>原始必验项需要本批证据。其他内容可按本单调整。{advice}</p>
      {plan.items.map(item=><div className="delivery-line" key={item.id}>
        <div><b>{item.title}</b><p>{item.text}</p></div>
        <select disabled={base?.items.some(original=>original.id===item.id&&mandatory(original))} aria-label={item.title+"的交接方式"} value={item.category} onChange={e=>choose(item.id,e.target.value as Category)}>
          {categories.map(c=><option key={c} value={c}>{categoryLabels[c]}</option>)}
        </select>
      </div>)}
    </details>
  </>;
}

export function DeliveryBoard({id,runId,revision}:{id:number;runId?:number;revision:number}){
  const q=useQuery({queryKey:["delivery",id,runId,runId?0:revision],
    queryFn:()=>api.getDeliveryBoard({project_id:id,run_id:runId}),refetchInterval:runId?15000:false});
  if(!q.data)return q.error?<p role="alert">{q.error.message}</p>:null;
  const {plan,run}=q.data;
  if(!run&&!plan?.items.length&&!plan?.awaiting_confirmation)return null;
  const items=plan?.items??[],nodes=items.filter(i=>i.source==="node");
  const required=run?.required??[...new Set(items.filter(i=>i.category==="required").map(i=>i.check))];
  const status=(check:string)=>run?.checks.find(c=>c.check===check);
  const passed=required.filter(check=>status(check)?.status==="pass").length;
  const applied=nodes.filter(mandatory);
  const verified=applied.filter(i=>status(i.check)?.status==="pass").length;
  const seconds=run?.elapsed_seconds;
  const other=run?.checks.filter(c=>!required.includes(c.check)&&c.status==="fail")??[];
  return <details className="delivery-panel" aria-label="交付看板">
    <summary>
      <strong>{run?"执行单 #"+run.id:"下次制作"}</strong>
      {run?<span>{required.length?"必验通过 "+passed+" / "+required.length:"未设必验项"}</span>:<span>必验 {required.length} 项</span>}
      {run&&!!applied.length?<span>成果有据 {verified} / {applied.length}</span>:<span>已确认成果 {nodes.length}</span>}
      {plan?.awaiting_confirmation&&<span>未带入草稿</span>}
      {run?.checks.some(c=>c.status==="fail")&&<b className="delivery-alert">有未通过项</b>}
    </summary>
    <Warning plan={plan}/>
    <p>{freedom}</p>
    {run?<p>交付 {run.batches} 批 · 回应批注 {run.revisions} 批 · {seconds==null?"未开始":"已历时 "+Math.floor(seconds/60)+" 分 "+seconds%60+" 秒"} · {run.accepted?"已人工验收":"未人工验收"}</p>:null}
    {run&&<p>{run.review?"最近人工评分　画面 "+run.review.visual+"　表达 "+run.review.expression+"　工程 "+run.review.engineering:"暂无本单人工评分"}</p>}
    {run&&<p>只统计当前交付批次关联到产物的通过记录。完成交稿不会计为已落实。</p>}
    {[...required,...other.map(c=>c.check)].map(check=>{
      const result=status(check);
      return <div className="delivery-line" key={check}>
        <div><b>{check}</b>{result?.note&&<p>{result.note}</p>}{result?.ref&&<small>{result.ref}</small>}</div>
        <strong data-proof={result?.status}>{run?labels[result?.status??"pending"]:"建单后验收"}</strong>
      </div>;
    })}
    {!!items.length&&<details><summary>查看{run?"冻结":"待交接"}内容 · {items.length} 条</summary>
      {items.map(i=><div key={i.id} className="delivery-line">
        <div><b>{i.title}</b><p>{i.text}</p>{i.source==="node"&&mandatory(i)&&<small>核对项　{i.check} · {labels[status(i.check)?.status??"pending"]}{status(i.check)?.ref&&" · "+status(i.check)?.ref}</small>}</div>
        <span>{categoryLabels[i.category]}</span>
      </div>)}
    </details>}
    <a href={"?module=plan&project="+id+"#plan-taskpack"}>核对下次制作交接 →</a>
  </details>;
}
