// 项目类型与按类型推荐（借鉴 taste-skill：先判断是哪一类片子）。只是推荐，不限制使用其他单元。
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api";
import { Badge, GhostButton, Select, TextInput, useInvalidate } from "../../app/shared";

const EFFECTS_LABEL: Record<string, string> = { restrained: "特效克制", moderate: "特效适中", rich: "特效可以放开" };

export function FilmTypePanel({ projectId, current }: { projectId: number; current: string }) {
  const invalidate = useInvalidate();
  const types = useQuery({ queryKey: ["semantic-category-options",projectId], queryFn: () => api.listSemanticCategories({project_id:projectId}) });
  const selection=types.data?.selected??current;
  const rec = useQuery({ queryKey: ["film-type-recommend", projectId, current], queryFn: () => api.recommendForProject({ project_id: projectId }) });
  const [msg, setMsg] = useState("");
  const save = useMutation({
    mutationFn: (filmType: string) => api.setProjectSemanticCategory({project_id:projectId,category_id:filmType as Parameters<typeof api.setProjectSemanticCategory>[0]["category_id"]}),
    onSuccess: () => { setMsg(""); invalidate(); },
    onError: error => setMsg(`保存失败：${String(error)}`),
  });
  // The interactive panel always requests the complete view; a compact AI
  // receipt is a different response shape and has no full narrative fields.
  const data = rec.data && "duration" in rec.data ? rec.data : undefined;
  const details=useQuery({queryKey:["film-type-detail",current],enabled:!!current,staleTime:Infinity,
    queryFn:()=>api.listFilmTypes({view:"full",id:current as Parameters<typeof api.listFilmTypes>[0]["id"]})});
  const selected=details.data?.types[0];
  const type=selected&&"structure" in selected?selected:undefined;
  const [seconds, setSeconds] = useState("");
  const brief = useQuery({ queryKey: ["creative-brief", projectId, current], queryFn: () => api.getCreativeBrief({ project_id: projectId }), enabled: Boolean(current) });
  const direction = brief.data?.brief?.direction;
  const styleCard = brief.data?.brief?.type_style;
  const scaffold = useMutation({
    mutationFn: (append: boolean) => api.scaffoldScenesFromStructure({ project_id: projectId, append, ...(Number(seconds) > 0 ? { total_seconds: Number(seconds) } : {}) }),
    onSuccess: result => { setMsg(`已生成 ${result.created.length} 个空场景：${result.created.map(item => item.title).join("、")}，到视觉规划里补内容`); invalidate(); },
    onError: error => setMsg(String(error).includes("已有") ? `${String(error).replace(/^Error:\s*/, "")}。可以点「接在后面生成」。` : `生成失败：${String(error)}`),
  });
  return (
    <div>
      <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>项目类型<span className="ml-2 text-xs">参考项目目标和分镜，片型仅提供默认建议</span></span>
      <Select aria-label="项目类型" value={selection} disabled={save.isPending||types.isPending} onChange={event => save.mutate(event.target.value)}>
        <option value="">未选择</option>
        {(types.data?.categories ?? []).filter(type=>type.enabled||type.id===selection).map(type => <option key={type.id} value={type.id} disabled={!type.enabled}>{type.label}{!type.enabled?"（停用）":""}</option>)}
      </Select>
      {selection.startsWith("custom-")&&<p className="text-xs" style={{color:"var(--dim)"}}>自定义类别 · 基础片型为 {types.data?.categories.find(c=>c.id===current)?.label??current}，语义提示以该类别为准。</p>}
      {msg ? <p role="alert" className="mt-1 text-xs">{msg}</p> : null}
      {data&&!data.type&&<div className="mt-2 text-xs" style={{color:"var(--dim)"}}>
        <p>{data.duration.note}</p>
        {[...data.styles,...data.units].map(item=><p key={item.system_id+"/"+item.id}>{item.name} · 命中 {item.matched_by.join("、")}</p>)}
      </div>}
      {data?.type ? <div className="mt-2 grid gap-1 text-xs">
        <p><Badge tone="accent">{EFFECTS_LABEL[data.type.effects] ?? data.type.effects}</Badge> <span style={{ color: "var(--dim)" }}>{data.duration.note}</span></p>
        {data.type.guidance.length ? <ul>{data.type.guidance.map(item => <li key={item}>· {item}</li>)}</ul> : null}
        {direction && <details className="my-1 rounded border-l-2 px-3 py-2" style={{borderColor:"var(--border)"}}>
          <summary className="cursor-pointer font-bold">风格试样 · 同一段内容，比较三种处理</summary>
          <p className="my-1" style={{color:"var(--dim)"}}>在项目目标或分镜中写明偏好。各场可以不同，试样不改动原有绑定。</p>
          {direction.exclude.length>0 && <p>排除项（按各场要求核对）　{direction.exclude.join("、")}</p>}
          <ol className="grid gap-1">{direction.trials.map((trial,i)=><li key={trial}><b>{["原样","细节","变化"][i]}</b>　{trial}</li>)}</ol>
        </details>}
        {styleCard ? <details>
          <summary className="cursor-pointer">类型风格卡 · {styleCard.status === "reference-only" ? "仅供对照，优先使用项目选定的风格" : "默认建议"}</summary>
          <div className="mt-1 grid gap-1">
            <ul className="grid gap-1">{styleCard.traits.map(trait => <li key={trait.axis}><strong>{trait.axis}：</strong>{trait.choice} <span style={{ color: "var(--dim)" }}>检查：{trait.verify}</span></li>)}</ul>
            <p>避免：{styleCard.avoid.join("；")}</p>
            <p>样片：{styleCard.example.title}。{styleCard.example.reading}</p>
            <p style={{ color: "var(--dim)" }}>明确参考优先；事实、图层和绑定约束照旧。</p>
          </div>
        </details> : null}
        {type?.structure.length ? <div>
          <p>推荐结构：{type.structure.map(beat => `${beat.title} ${Math.round(beat.share * 100)}%`).join(" → ")}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <TextInput aria-label="总时长（秒）" placeholder={`总时长秒数（默认 ${Math.round((type.duration[0] + type.duration[1]) / 2)}）`} value={seconds} onChange={event => setSeconds(event.target.value)} />
            <GhostButton disabled={scaffold.isPending} onClick={() => scaffold.mutate(false)}>按结构生成空场景</GhostButton>
            <GhostButton disabled={scaffold.isPending} onClick={() => scaffold.mutate(true)}>接在后面生成</GhostButton>
          </div>
        </div> : null}
        {type?.avoid.length ? <p>这一类要避免：{type.avoid.join("；")}</p> : null}
        {data.standards.length ? <p>优先核对的判断标准：{data.standards.map(item => item.name).join("、")}</p> : null}
        {data.styles.length ? <p>推荐的影片风格：{data.styles.map(item => `${item.name}（${item.system_id}${item.reason === "explicit" ? "，声明适合" : `，命中 ${item.matched_by.join("、")}`}）`).join("；")}</p>
          : <p style={{ color: "var(--dim)" }}>暂无匹配的影片风格单元，可按分镜要求试样。</p>}
        {data.units.length ? <details>
          <summary className="cursor-pointer">相关的技能、模板和其他单元（{data.units.length}）</summary>
          <ul style={{ color: "var(--dim)" }}>{data.units.map(item => <li key={item.system_id + item.id}>{item.name}（{item.id}，{item.system_id}）· {item.reason === "explicit" ? "声明适合" : item.matched_by.join("、")}</li>)}</ul>
        </details> : null}
        {brief.data?.brief ? <details>
          <summary className="cursor-pointer">创作简报（任务包里同样带上，AI 开工前先读）</summary>
          <div className="mt-1 grid gap-1">
            <p>结构：{brief.data.brief.structure.beats.map(beat => `${beat.title}${beat.target_seconds !== null ? ` ${beat.target_seconds}s` : ""}`).join(" → ")}</p>
            <p style={{ color: "var(--dim)" }}>现有场景：{brief.data.brief.structure.current_scenes.map(scene => `${scene.title}${scene.seconds !== null ? ` ${scene.seconds}s` : ""}`).join(" → ") || "还没有"}</p>
            {brief.data.brief.styles.length ? <p>风格：{brief.data.brief.styles.map(item => `${item.name}（${item.source === "stack" ? "设计系统栈" : "按项目推荐"}）`).join("、")}</p> : null}
            {brief.data.brief.avoid.length>0 && <p>需要留意　{brief.data.brief.avoid.map(item => item.item).join("；")}</p>}
            <p>交付前清单：</p>
            <ul>{brief.data.brief.checklist.map(item => <li key={item.source + item.item}>☐ {item.item} <span style={{ color: "var(--dim)" }}>· {item.source}</span></li>)}</ul>
          </div>
        </details> : null}
        {data.not_for.length ? <details>
          <summary className="cursor-pointer">不适合这个类型的单元（{data.not_for.length}）</summary>
          <ul style={{ color: "var(--dim)" }}>{data.not_for.map(item => <li key={item.system_id + item.id}>{item.name}（{item.id}）· {item.reason}</li>)}</ul>
        </details> : null}
      </div> : null}
    </div>
  );
}
