import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {api} from "./api";
import {diffusionKeys,diffusionLabels} from "../../shared/creative-chain";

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
