import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, requestImagination } from "../../api";
import { TextArea, useInvalidate } from "../../app/shared";

type Brief = Awaited<ReturnType<typeof api.getProjectImagination>>;
type Props = {id:number; disabled:boolean};

export function ImaginationPanel({id,disabled}:Props) {
  const [opened,open]=useState(false);
  const query=useQuery({enabled:opened,queryKey:["imagination",id],
    queryFn:()=>api.getProjectImagination({project_id:id,include_previous:true})});
  if(!opened||(!query.data&&!query.error))return <section aria-label="项目想象池" className="mb-4 rounded-lg border p-4 text-sm" style={{background:"var(--surface)",borderColor:"var(--border)"}}>
    <button type="button" className="font-semibold" aria-expanded={opened} onClick={()=>open(true)}>▸ 想象池 · {opened?"读取中…":"AI 参考"}</button>
  </section>;
  if(query.error) return <p role="alert">{query.error.message}</p>;
  if(!query.data) return null;
  return <Editor id={id} disabled={disabled} brief={query.data}/>;
}

function Editor({id,disabled,brief}:Props & {brief:Brief}) {
  const invalidate=useInvalidate();
  const {state}=brief;
  const [draft,setDraft]=useState<Brief["state"]|null>(null);
  const [expanded,setExpanded]=useState(true);
  const [reference,setReference]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const value=draft ?? state;
  const stale=value.revision!==state.revision;
  const save=useMutation({
    mutationFn:(operation:"adopt"|"skip"|"reopen"|"brief")=>api.saveProjectImagination({
      project_id:id,expected_revision:value.revision,operation,
      ...(operation==="adopt" && {intent:value.intent}),
      constraints:value.constraints,references:value.references,
    }),
    onSuccess:next=>{
      setExpanded(next.phase==="open");
      setDraft(null);
      setNotice(next.phase==="adopted"?"已采用，后续新单将使用这段意图。":next.phase==="open"?"可从原始需求重新构思。":"已跳过构思。");
      invalidate();
    },
    onError:e=>{setNotice(e.message);invalidate();},
  });
  async function imagine(){
    const abort=new AbortController();
    controller.current=abort;
    setBusy(true);
    setNotice("");
    try{
      const card=brief.materials?.find(m=>"card:"+m.id===reference);
      const refs=reference==="notes"?value.references:card?[card.title,card.body,card.asset?.name].filter(Boolean).join(" "):undefined;
      const intent=await requestImagination({title:brief.title,goal:brief.goal,constraints:value.constraints,references:refs},abort.signal);
      if(!abort.signal.aborted) setDraft({...value,intent});
    }catch(e){if(!abort.signal.aborted)setNotice(e instanceof Error?e.message:"未生成构思");}
    finally{setBusy(false);controller.current=null;}
  }
  const blocked=disabled||save.isPending||stale;
  return <section aria-label="项目想象池" className="mb-4 rounded-lg border p-4 text-sm"
    style={{background:"var(--surface)",borderColor:"var(--border)"}}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className="font-semibold" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        {expanded?"▾":"▸"} 想象池 · {{open:"AI 参考",adopted:"已采用",skipped:"按原需求继续"}[state.phase]}{draft?" · 未保存":""}
      </button>
      {state.phase!=="open" && <button type="button" className="app-button" disabled={blocked||busy||!!draft}
        onClick={()=>save.mutate("reopen")}>重新构思</button>}
    </div>
    {expanded&&<p className="mt-2" style={{color:"var(--dim)"}}>AI 按需读取参考资料。无需采用或跳过即可继续制作。</p>}
    {!expanded && state.intent && <p className="mt-2 whitespace-pre-wrap break-words">{state.intent}</p>}
    {expanded && <>
      <p className="my-2 whitespace-pre-wrap break-words" style={{color:"var(--dim)"}}>{brief.goal || "先在项目信息里补充创作目标，也可以直接写下构思。"}</p>
      <fieldset disabled={blocked||busy}>
        <details className="mb-3">
          <summary className="cursor-pointer">明确约束与参考资料{value.constraints||value.references?" · 已填写":"（可选）"}</summary>
          <label>用户明确要求<TextArea maxLength={8000} rows={2} value={value.constraints}
            onChange={e=>setDraft({...value,constraints:e.target.value})}/></label>
          <label>参考资料说明<TextArea maxLength={16000} rows={2} value={value.references}
            onChange={e=>setDraft({...value,references:e.target.value})}/></label>
          <button type="button" className="app-button" disabled={!draft || draft.intent!==state.intent}
            onClick={()=>save.mutate("brief")}>保存要求并重新构思</button>
        </details>
        {!!(value.references||brief.materials?.length)&&<label className="mb-2 block">本次构思参考
          <select className="block w-full" value={reference} onChange={e=>setReference(e.target.value)}>
            <option value="">只看目标与明确要求</option>
            {value.references&&<option value="notes">项目参考说明</option>}
            {brief.materials?.map(m=><option key={m.id} value={"card:"+m.id}>线索 · {m.title}</option>)}
          </select>
        </label>}
        <TextArea aria-label="项目创作意图" rows={4} maxLength={8000} value={value.intent??""}
          placeholder="自由描述希望观众感受到的效果，也可以让 AI 先想。"
          onChange={e=>setDraft({...value,intent:e.target.value})}/>
      </fieldset>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="app-button" disabled={!busy&&(blocked||!brief.goal.trim())}
          onClick={()=>busy?controller.current?.abort():void imagine()}>{busy?"取消构思":"AI 自由构思"}</button>
        <button type="button" className="app-button app-primary-solid" disabled={blocked||busy||!value.intent?.trim()||!draft}
          onClick={()=>save.mutate("adopt")}>采用构思</button>
        {state.previous && !value.intent && <button type="button" className="app-button" disabled={blocked||busy}
          onClick={()=>setDraft({...value,intent:state.previous})}>取回上次构思</button>}
        {state.phase==="open" && <button type="button" className="app-button" disabled={blocked||busy}
          onClick={()=>save.mutate("skip")}>跳过构思</button>}
        {draft && <button type="button" className="app-button" disabled={save.isPending||busy}
          onClick={()=>{setDraft(null);setNotice("");}}>放弃修改</button>}
      </div>
    </>}
    {(notice||disabled||stale) && <p className="mt-2" role="status">{stale?"项目已更新。请复制需要保留的内容，再放弃修改以读取新版。":disabled?"请先保存项目信息。":notice}</p>}
  </section>;
}
