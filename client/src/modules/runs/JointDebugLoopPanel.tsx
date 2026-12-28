import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { jointStopLabels, type JointLoopReport } from "../../../../shared/joint-debug-loop";
import { apiFetch } from "../../control-auth";

async function request<T>(url:string,body?:unknown):Promise<T> {
  const response=await apiFetch(url,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:undefined);
  const result=await response.json() as {ok:boolean;error?:string;data:T};
  if(!response.ok||!result.ok)throw new Error(result.error??"调试回执暂不可用");
  return result.data;
}
const target={minHeight:44,paddingInline:12};
const endpoint="/api/debug-joint-loop";
export function JointDebugLoopPanel({runId,finished}:{runId:number;finished:boolean}) {
  const [open,setOpen]=useState(false),[baseline,setBaseline]=useState<"fault"|"nominal">("fault");
  const queryClient=useQueryClient();
  const key=["joint-debug-loop",runId];
  const base=endpoint+"?run="+runId;
  const query=useQuery({queryKey:key,enabled:open,queryFn:()=>request<JointLoopReport|null>(base),
    refetchInterval:state=>open&&state.state.data?.state==="running"?800:false});
  const mutation=useMutation({mutationFn:(body:unknown)=>request<{id:string}>(endpoint,body),
    onSuccess:()=>{void queryClient.invalidateQueries({queryKey:key});}});
  const r=query.data;
  const image=(name:string)=>`${base}&id=${r?.id}&image=${name}`;
  return <details className="mt-3" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary style={{minHeight:44,alignContent:"center",cursor:"pointer"}}>自动复测 · 小人关节</summary>
    {open?<div className="grid gap-2 text-sm">
      <p>固定原动作和接触点，只检查线宽引起的轮廓缺口。最多三轮，不改资源、不发布。</p>
      {!finished?<div className="flex flex-wrap gap-2">
        <select aria-label="关节复测样本" style={target} value={baseline} disabled={mutation.isPending||r?.state==="running"}
          onChange={e=>setBaseline(e.currentTarget.value==="nominal"?"nominal":"fault")}>
          <option value="fault">缩细故障样本</option><option value="nominal">当前标称宽度</option>
        </select>
        {r?.state==="running"
          ? <button type="button" style={target} disabled={mutation.isPending} onClick={()=>mutation.mutate({action:"stop",run_id:runId,id:r.id})}>停止复测</button>
          : <button type="button" style={target} disabled={mutation.isPending} onClick={()=>mutation.mutate({action:"start",run_id:runId,baseline})}>开始复测</button>}
      </div>:null}
      {mutation.error||query.error?<p role="alert">{(mutation.error??query.error)?.message}</p>:null}
      {r?<><p role="status">{r.state==="running"?"正在逐轮取帧…":r.stop?jointStopLabels[r.stop]:"调试已结束"}{r.bestRound!==null?` · 最佳：${r.bestRound===0?"基准":`第 ${r.bestRound} 轮`}`:""}</p>
        {r.error?<p>{r.error}</p>:null}
        {r.rounds.length?<ol className="grid gap-1">
          {r.rounds.map(x=><li key={x.round}>{x.round===0?"基准":`第 ${x.round} 轮`} · 线宽 {x.width} · 未覆盖 {x.metrics.missed}/{x.metrics.samples} · {x.elapsedMs} ms{x.kept?" · 保留作比较":""}</li>)}
        </ol>:null}
        {r.rounds[0]&&r.bestRound!==null&&r.bestRound>0?<div className="grid gap-2 sm:grid-cols-2">
          <figure><img src={image(r.rounds[0].image)} alt="固定时刻的基准关节轮廓"/><figcaption>基准</figcaption></figure>
          <figure><img src={image(r.rounds[r.bestRound]!.image)} alt="相同时间点的最佳候选"/><figcaption>最佳候选</figcaption></figure>
        </div>:null}
      </>:null}
    </div>:null}
  </details>;
}
