import { useId, useState, type CSSProperties, type PointerEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { api } from "../api";
import "./ceramic-review.css";
import { apiFetch } from "../control-auth";

const mechanics = z.enum(["indexed", "glaze"]);
const time = z.number().int().min(60).max(2000);
const recipe = z.object({
  format: z.literal("director-desk/ceramic-review@1"),
  title: z.string().min(1).max(100),
  source: z.string().min(1).max(150),
  timing: z.object({ travel: time, apply: time, slowRelease: time, quickRelease: time }),
  variants: z.tuple([mechanics, mechanics]).refine(([a,b]) => a !== b, "盲看需要两个不同样件"),
});
type Recipe = z.infer<typeof recipe>;
type Variation = z.infer<typeof mechanics>;
const slots = ["A", "B"] as const;
type Choice = typeof slots[number] | "equal";

function restoreDraft(key: string) {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? "null");
    return z.object({level:z.number().int().min(0).max(100), choice:z.enum(["A","B","equal",""]), note:z.string().max(1000), section:z.enum(["timing","dial"])}).parse(value);
  } catch { return { level:35, choice:"" as const, note:"", section:"timing" as const }; }
}

function ButtonContrast({ spec, pressed, change }: { spec:Recipe; pressed:boolean; change:(next:boolean)=>void }) {
  const { travel, apply, slowRelease, quickRelease } = spec.timing;
  return <section aria-label="复位时序对照">
    <p className="ceramic-description">{spec.source}。两块样件同步操作，唯一变量是釉色退回所需时间。</p>
    <div className="ceramic-pair">
      {[{name:"延迟退色",release:slowRelease},{name:"同步退色",release:quickRelease}].map(({name,release}) =>
        <article key={name} className="ceramic-card">
          <header><h3>{name}</h3><span>{release} ms</span></header>
          <div className="ceramic-plinth">
            <button type="button" className="ceramic-push" aria-label={`${name}按钮`} aria-pressed={pressed} data-depressed={pressed}
              style={{"--travel":`${travel}ms`,"--apply":`${apply}ms`,"--release":`${release}ms`} as CSSProperties} onClick={()=>change(!pressed)}>
              <span className="ceramic-cap"><span className="ceramic-push-glaze" /><span className="ceramic-etch" /></span>
            </button>
          </div>
          <p>{pressed ? "已压下 · 再按一次复位" : "已弹起 · 点按锁定"}</p>
        </article>
      )}
    </div>
    <p className="ceramic-description">两版的机械行程均用 {travel} ms，按下时釉色均用 {apply} ms。</p>
  </section>;
}

function Dial({ slot, variant, value, onChange }: { slot:string; variant:Variation; value:number; onChange:(value:number)=>void }) {
  const rangeId = useId();
  const angle = -135 + value * 2.7;
  function rotate(event: PointerEvent<HTMLDivElement>) {
    const surface = event.currentTarget;
    const rect = surface.getBoundingClientRect();
    const dx = event.clientX - rect.left - rect.width / 2;
    const dy = event.clientY - rect.top - rect.height / 2;
    if (Math.hypot(dx,dy) < 14) return;
    const degrees = Math.atan2(dx,-dy) * 180 / Math.PI;
    if (Math.abs(degrees) <= 140) onChange(Math.min(100,Math.max(0,Math.round((degrees + 135) / 2.7))));
  }
  return <article className="ceramic-card">
    <header><h3>样件 {slot}</h3><output htmlFor={rangeId}>{value}<span> / 100</span></output></header>
    <div className="ceramic-plinth">
      <div className={`ceramic-dial ceramic-mechanic-${variant}`} style={{"--dial-angle":`${angle}deg`,"--intensity":value/100} as CSSProperties}
        aria-hidden="true" onPointerDown={event=>{if (event.button===0) { event.currentTarget.setPointerCapture(event.pointerId);rotate(event);}}}
        onPointerMove={event=>{if(event.currentTarget.hasPointerCapture(event.pointerId)) rotate(event);}}>
        <div className="ceramic-dial-track">
          {Array.from({length:11},(_,i)=><i key={i} data-lit={i*10 <= value} style={{rotate:`${i*27-135}deg`}} />)}
        </div>
        <div className="ceramic-dial-ceramic"><div className="ceramic-dial-glaze" /><div className="ceramic-dial-needle" /></div>
      </div>
    </div>
    <label htmlFor={rangeId}>样件 {slot} 档位</label>
    <input id={rangeId} type="range" min="0" max="100" value={value} aria-valuetext={`${value} 档`} onChange={event=>onChange(Number(event.target.value))} />
  </article>;
}

export default function CeramicReview({ refPath, label, runId, projectId, batchId, writable, priorFeedback }: {
  refPath:string; label:string; runId:number; projectId:number; batchId:string; writable:boolean; priorFeedback:boolean;
}) {
  const client = useQueryClient();
  const key = `director.ceramic.${runId}.${batchId}.${refPath}`;
  const [draft,setDraft] = useState(() => restoreDraft(key));
  const [revealed,setRevealed] = useState(false);
  const [pressed,setPressed] = useState(false);
  const update = (patch:Partial<typeof draft>) => {
    const next = {...draft,...patch};
    setDraft(next);
    try {sessionStorage.setItem(key,JSON.stringify(next));} catch { /* 可以继续当前操作 */ }
  };
  const query = useQuery({
    queryKey:["ceramic-review",refPath],
    queryFn:async ({signal})=>{
      const response=await apiFetch("/"+refPath,{signal});
      if(!response.ok) throw new Error("读取交互样件失败");
      return recipe.parse(await response.json());
    },
  });
  const submit = useMutation({
    mutationFn:() => {
      const pick = draft.choice === "equal" ? "无明显差别" : `样件 ${draft.choice}`;
      return api.createAnnotation({project_id:projectId,run_id:runId,batch_id:batchId,output_label:label,
        address:`陶瓷盲看 · ${pick} · ${draft.level} 档`,kind:"keep",
        text:`旋钮盲看选择 ${pick}\n同步档位 ${draft.level} / 100\n${draft.note.trim()}`.trim()});
    },
    onSuccess:async () => {
      update({choice:"",note:""});
      await client.invalidateQueries({queryKey:["annotations",runId]});
    },
  });
  const spec = query.data;
  if (!spec) return query.isError ? <p role="alert">{query.error.message}</p> : <p role="status">正在读取交互样件…</p>;
  const hasFeedback = priorFeedback || submit.isSuccess;
  return <div className="ceramic-review">
    <nav aria-label="实验步骤" className="ceramic-switch">
      <button type="button" aria-pressed={draft.section==="timing"} onClick={()=>update({section:"timing"})}>复位对照</button>
      <button type="button" aria-pressed={draft.section==="dial"} onClick={()=>update({section:"dial"})}>旋钮盲看</button>
    </nav>
    {draft.section==="timing" ? <ButtonContrast spec={spec} pressed={pressed} change={setPressed}/> : <section aria-label="旋钮盲看">
      <p className="ceramic-description">拖动任一旋钮或移动滑杆，两边会同步。试着从高档位迅速调回低档，比较哪边更容易察觉档位变化。</p>
      <div className="ceramic-pair">{spec.variants.map((variant,index)=><Dial key={slots[index]} slot={slots[index]!} variant={variant} value={draft.level} onChange={level=>update({level})}/>)}</div>
      <div className="ceramic-presets"><button type="button" onClick={()=>update({level:85})}>调到 85 档</button><button type="button" onClick={()=>update({level:15})}>退回 15 档</button></div>
      {writable ? (
        <form className="ceramic-feedback" onSubmit={event=>{event.preventDefault();if(draft.choice && !submit.isPending && !hasFeedback)submit.mutate();}}>
          <fieldset disabled={hasFeedback || submit.isPending}>
            <legend>更愿意保留哪一种反馈</legend>
            <div className="ceramic-choices">
              {([["A","样件 A"],["B","样件 B"],["equal","无明显差别"]] as const).map(([choice,name])=>
                <label key={choice}><input type="radio" name="ceramic-choice" value={choice} checked={draft.choice===choice} onChange={()=>update({choice:choice as Choice})}/>{name}</label>)}
            </div>
            <label>理由<textarea value={draft.note} onChange={event=>update({note:event.target.value})} rows={2} maxLength={1000} placeholder="例如：从 85 档退回 15 档时，哪边更容易判断已到位？"/></label>
            <button type="submit" className="review-primary" disabled={!draft.choice}>保存为审片批注</button>
          </fieldset>
          {submit.isError ? <p role="alert">{submit.error.message}</p> : null}
        </form>
      ) : null}
      {hasFeedback ? <div className="ceramic-result"><p role="status">盲看反馈已存入本批次的审片批注。</p>
        <button type="button" aria-expanded={revealed} onClick={()=>setRevealed(!revealed)}>{revealed?"收起样件机制":"查看样件机制"}</button>
        {revealed ? <ul>{spec.variants.map((variant,index)=><li key={variant}>样件 {slots[index]} · {variant==="glaze"?"档位即时到达，釉色另有扩散与退回时序":"以离散刻度即时显示档位"}</li>)}</ul> : null}
      </div> : null}
    </section>}
  </div>;
}
