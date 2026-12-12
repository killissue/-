import { type StageStyleSelection, type StyleVotes, styleStageNames, styleStageSchema } from "../../../../shared/stage-style";
// 项目设计系统栈（综合体第 4 期）：多套设计系统有序叠加，靠下的（列表后面）优先；每项可选用法；可钉选单元或 Token 的来源。
// 编辑时实时预览合并结果和冲突报告；互斥冲突只警告，不阻止保存或建执行单。
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { stackRoleLabels, type DesignStackInput, type StackResolution } from "../../../../shared/design-stack";
import { type ApiResponse, api } from "../../api";
import { Badge, Chip, GhostButton, PrimaryButton, Select, TextArea, TextInput, useInvalidate } from "../../app/shared";

type Role = keyof typeof stackRoleLabels;
const originLabel: Record<string, string> = { vendored: "上游", core: "核心", user: "自建", fork: "派生" };

function pinsText(stack: DesignStackInput): string {
  return [...Object.entries(stack.pins.units).map(([id, sys]) => `单元 ${id} = ${sys}`), ...Object.entries(stack.pins.tokens).map(([name, sys]) => `Token ${name} = ${sys}`),
    ...Object.entries(stack.pins.versions).map(([id, version]) => `版本 ${id} = ${version}`)].join("\n");
}
function parsePins(text: string): { pins: DesignStackInput["pins"]; error: string } {
  const pins: DesignStackInput["pins"] = { units: {}, tokens: {}, versions: {} };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const match = /^(单元|Token|版本)\s+(\S+)\s*=\s*(\S+)$/i.exec(line);
    if (!match) return { pins, error: `看不懂这一行：「${line}」，格式为「单元 <单元 id> = <设计系统 id>」「Token <名称> = <设计系统 id>」或「版本 <单元 id> = <版本号>」` };
    (match[1] === "单元" ? pins.units : match[1] === "版本" ? pins.versions : pins.tokens)[match[2]!] = match[3]!;
  }
  return { pins, error: "" };
}

// 叠放示意：把 resolution.layers 倒过来画（优先级高的在上面，像图层面板一样"上层覆盖下层"），
// 帮助直观理解栈在制作中实际起的作用——而不是只看文字版的"从上到下"说明。
const countLabels: Record<keyof StackResolution["unit_counts"], string> = {
  active: "生效", overridden: "被覆盖", excluded: "互斥停用", disabled: "停用", deprecated: "已弃用",
};
const countTone: Record<keyof StackResolution["unit_counts"], string> = {
  active: "var(--ok)", overridden: "var(--accent)", excluded: "var(--danger)", disabled: "var(--dim)", deprecated: "var(--dim)",
};

function StackDiagram({ resolution, nameOf, dirty }: { resolution?: StackResolution; nameOf: (id: string) => string; dirty: boolean }) {
  if (!resolution || !resolution.layers.length) return <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>还没有启用任何设计系统层，画面和判断标准全部来自 core。</p>;
  const ordered = [...resolution.layers].reverse();
  return (
    <div className="mt-3" aria-label="设计系统栈叠放示意">
      <p className="text-xs" style={{ color: "var(--dim)" }}>{dirty ? "预览" : "当前"}叠放（最上层优先级最高，和下层撞到同一个单元 id 或 Token 名时以上层为准）：</p>
      <div className="mt-2 flex flex-col" style={{ gap: 6 }}>
        {ordered.map((layer, index) => {
          const isPrimary = layer.system_id === resolution.primary_system_id;
          return (
            <div key={`${layer.system_id}-${layer.via}`} className="rounded-md border px-3 py-2 text-xs"
              style={{
                borderColor: isPrimary ? "var(--accent-dim)" : "var(--border)", background: "var(--surface2)",
                marginLeft: index * 10, boxShadow: `0 ${2 + index}px ${4 + index * 2}px rgba(0,0,0,${(0.06 + index * 0.02).toFixed(2)})`,
              }}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono2" style={{ color: "var(--dim)" }}>{ordered.length - index}</span>
                <strong>{nameOf(layer.system_id)}</strong>
                <Chip>{originLabel[layer.origin] ?? layer.origin}</Chip>
                <Chip>{stackRoleLabels[layer.role]}</Chip>
                {isPrimary ? <Badge tone="accent">视觉基础</Badge> : null}
                {layer.via !== layer.system_id ? <span style={{ color: "var(--dim)" }}>继承自「{nameOf(layer.via)}」带入</span> : null}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>↑ 越靠上越先生效 · ↓ core 兜底在最下面</p>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        {(Object.keys(countLabels) as (keyof StackResolution["unit_counts"])[]).map(key => resolution.unit_counts[key] ? (
          <span key={key} className="rounded border px-1.5 py-0.5" style={{ borderColor: "var(--border)", color: countTone[key] }}>
            {countLabels[key]} {resolution.unit_counts[key]}
          </span>
        ) : null)}
      </div>
    </div>
  );
}

type StyleState = NonNullable<ApiResponse<typeof api,"getProjectDesignStack">["stage_style"]>;

function StageStylePicker({projectId, current}: {projectId:number;current:StyleState}) {
  const invalidate=useInvalidate();
  const [stage,setStage]=useState<keyof StageStyleSelection>("visual");
  const [query,setQuery]=useState("");
  type Draft={version:number;selection:StageStyleSelection;digests:Record<string,string>;preferences:StyleVotes};
  const [draft,setDraft]=useState<Draft|null>(null);
  const preferences=draft?.preferences ?? current.preferences ?? {};
  const selection=draft?.selection ?? current.selection;
  const selected=new Map(styleStageSchema.options.flatMap(s=>(selection[s] ?? []).map(id=>[id,s] as const)));
  const matches=useMutation({mutationFn:()=>api.getProjectDesignStack({project_id:projectId,style_preview:{stage,query:query.trim()}})});
  const preview=matches.data?.style_recommendation;
  const saved=useMutation({
    mutationFn:(value:Draft)=>api.setProjectDesignStack({project_id:projectId,
      expected_version:value.version,style_selection:value.selection,style_digests:value.digests,style_preferences:value.preferences}),
    onSuccess:()=>{setDraft(null);matches.reset();invalidate();},
  });
  const setItems=(s:keyof StageStyleSelection,items:number[],picked?:{id:number;digest:string},votes=preferences)=>{
    const next={...selection};
    if(items.length) next[s]=items; else delete next[s];
    saved.reset();
    const digests={...(draft?.digests ?? Object.fromEntries(Object.values(current.phases).flat().map(rule=>[rule.id,rule.digest])))};
    if (picked) digests[picked.id]=picked.digest;
    for (const id of Object.keys(digests)) if (!Object.values(next).some(ids=>ids?.includes(Number(id)))) delete digests[id];
    const retained=Object.fromEntries(Object.entries(votes).filter(([id])=>digests[id]));
    setDraft({version:draft?.version ?? current.version,selection:next,digests,preferences:retained});
  };
  const pending=draft!==null;
  return <details className="mt-2 rounded border p-3 text-sm">
    <summary className="cursor-pointer font-medium">分阶段风格 · 预览与选用</summary>
    <p className="mt-2 text-xs" style={{color:"var(--dim)"}}>只找当前阶段已验证的规则。加入待选不会应用；保存后只影响新执行单，不修改主风格或设计系统栈。</p>
    <div className="mt-2 flex flex-wrap gap-2">
      <Select aria-label="风格规则阶段" value={stage} onChange={event=>{setStage(styleStageSchema.parse(event.target.value));matches.reset();}}>
        {styleStageSchema.options.map(s=><option key={s} value={s}>{styleStageNames[s]}</option>)}
      </Select>
      <TextInput aria-label="本阶段想达到的效果" placeholder="留空按项目目标；例如：跨场保住主标签" maxLength={240}
        value={query} onChange={event=>{setQuery(event.target.value);matches.reset();}} />
      <GhostButton disabled={matches.isPending} onClick={()=>matches.mutate()}>预览推荐</GhostButton>
    </div>
    {matches.isError && <p role="alert">{matches.error.message}</p>}
    {preview && preview.stage===stage && <div className="mt-2 grid gap-2">
      {!preview.suggestions.length && <p>这个阶段没有匹配的规则。可以具体描述要看见的效果。</p>}
      {preview.suggestions.map(r=><article key={r.id} className="grid gap-1 rounded border p-2">
        <strong>{r.rule}</strong>
        {r.why && <span className="text-xs">设计理由 · {r.why}</span>}
        {r.conditions && <span className="text-xs">适用条件 · {r.conditions}</span>}
        {r.failure_bounds && <span className="text-xs">不适用 · {r.failure_bounds}</span>}
        {r.preference && <span className="text-xs">同版本反馈 · 多推荐 {r.preference.more} 项 · 少推荐 {r.preference.less} 项</span>}
        <span className="text-xs">怎么验：{r.check}</span>
        <span className="text-xs">依据：{r.reverse_case_id ? `已确认的逆向案件 #${r.reverse_case_id}` : r.source || "已验证经验"} · 命中 {r.matched_terms.join("、")}</span>
        <div><GhostButton disabled={selected.has(r.id)||(selection[stage]?.length ?? 0)>=4}
          onClick={()=>setItems(stage,[...(selection[stage] ?? []),r.id],r)}>{selected.has(r.id)?"已选":"加入待选"}</GhostButton></div>
      </article>)}
    </div>}
    {selected.size>0 && <p className="mt-2 text-xs">偏好只调整同等匹配时的推荐顺序。每个项目每条规则一票，保存后生效，移出即撤回。</p>}
    {selected.size>0 && <ul className="mt-2 grid gap-1">
      {[...selected].map(([id,s])=><li key={id} className="flex flex-wrap items-center gap-2">
        <span>{styleStageNames[s]} · #{id} · {current.phases[s]?.find(rule=>rule.id===id)?.rule ?? preview?.suggestions.find(rule=>rule.id===id)?.rule ?? "待复核或待保存"}</span>
        <Select aria-label={`规则 #${id} 的推荐偏好`} value={preferences[id]??""} disabled={saved.isPending}
          onChange={event=>{
            const votes={...preferences}, v=event.target.value;
            if(v==="more"||v==="less") votes[id]=v;
            else delete votes[id];
            setItems(s,selection[s]??[],undefined,votes);
          }}>
          <option value="">不表态</option><option value="more">多推荐</option><option value="less">少推荐</option>
        </Select>
        <GhostButton onClick={()=>setItems(s,(selection[s]??[]).filter(item=>item!==id))}>移出</GhostButton>
      </li>)}
    </ul>}
    {current.unavailable.length>0 && <p role="status" className="text-xs">不可用：{current.unavailable.map(item=>`#${item.id}`).join("、")}。不进入新执行单，可在上面移出。</p>}
    {pending && <div className="mt-2 flex gap-2">
      <PrimaryButton disabled={saved.isPending} onClick={()=>draft&&saved.mutate(draft)}>保存分阶段选择</PrimaryButton>
      <GhostButton disabled={saved.isPending} onClick={()=>{setDraft(null);saved.reset();}}>放弃待选</GhostButton>
    </div>}
    {saved.isError&&<p role="alert">{saved.error.message}</p>}
    {saved.isSuccess&&<p role="status">分阶段风格已保存</p>}
  </details>;
}

export function DesignStackPanel({ projectId }: { projectId: number }) {
  const invalidate = useInvalidate();
  const query = useQuery({ queryKey: ["design-stack", projectId], queryFn: () => api.getProjectDesignStack({ project_id: projectId }) });
  const [draft, setDraft] = useState<DesignStackInput | null>(null);
  const [pins, setPins] = useState("");
  const [adding, setAdding] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (query.data && !draft) { setDraft(query.data.stack); setPins(pinsText(query.data.stack)); }
  }, [query.data, draft]);
  const parsed = parsePins(pins);
  const candidate = draft ? { ...draft, pins: parsed.pins } : null;
  const dirty = Boolean(query.data && candidate && JSON.stringify(candidate) !== JSON.stringify(query.data.stack));
  const preview = useQuery({
    queryKey: ["design-stack-preview", projectId, JSON.stringify(candidate)],
    queryFn: () => api.previewDesignStack({ project_id: projectId, stack: candidate! }),
    enabled: Boolean(candidate) && dirty && !parsed.error,
    retry: false,
  });
  const save = useMutation({
    mutationFn: (stack: DesignStackInput) => api.setProjectDesignStack({ project_id: projectId, expected_version: query.data!.version, stack }),
    onSuccess: result => {
      setMsg(`已保存栈 v${result.version}${result.warnings.length ? `，有 ${result.warnings.length} 条警告` : ""}`);
      setDraft(null);
      invalidate();
    },
    onError: error => setMsg(`保存失败：${String(error)}`),
  });
  if (query.isError) return <p role="alert" className="text-xs">{query.error.message}</p>;
  if (query.isPending || !draft) return <p className="text-xs" style={{ color: "var(--dim)" }}>正在读取设计系统栈…</p>;
  const data = query.data;
  const shown = dirty ? preview.data : data;
  const nameOf = (id: string) => data.available_systems.find(item => item.id === id)?.name ?? id;
  const update = (next: Partial<DesignStackInput>) => { setMsg(""); setDraft({ ...draft, ...next }); };
  const move = (index: number, delta: number) => {
    const entries = [...draft.entries];
    const [item] = entries.splice(index, 1);
    entries.splice(index + delta, 0, item!);
    update({ entries });
  };
  const resolution = shown?.resolution;
  return (
    <details className="mt-3 rounded-md border p-3" style={{ borderColor: "var(--border)" }} open>
      <summary className="cursor-pointer text-sm">
        设计系统（可叠加）{data.stored ? <Badge tone="accent">已启用 v{data.version}</Badge> : <span className="ml-2 text-xs" style={{ color: "var(--dim)" }}>首次保存后启用设计系统栈</span>}
      </summary>
      <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>从上到下叠加，越靠下优先级越高；同 id 单元和同名 Token 以靠下的为准。互斥的单元只警告，自动保留靠下或钉选的一方。</p>
      <StackDiagram resolution={resolution} nameOf={nameOf} dirty={dirty} />
      <ol className="mt-2 grid gap-1 text-sm">
        <li>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={draft.include_core} onChange={event => update({ include_core: event.target.checked })} />
            core（公共工具、指南、模板、判断标准，总在最底层）
          </label>
        </li>
        {draft.entries.map((entry, index) => (
          <li key={entry.system_id} className="flex flex-wrap items-center gap-2">
            <span>{index + 1}. {nameOf(entry.system_id)}</span>
            <Chip>{originLabel[data.available_systems.find(item => item.id === entry.system_id)?.origin ?? ""] ?? ""}</Chip>
            <Select aria-label={`${entry.system_id} 的用法`} value={entry.role} onChange={event => update({ entries: draft.entries.map((item, i) => i === index ? { ...item, role: event.target.value as Role } : item) })}>
              {(Object.keys(stackRoleLabels) as Role[]).map(role => <option key={role} value={role}>{stackRoleLabels[role]}</option>)}
            </Select>
            <GhostButton ariaLabel="上移" disabled={index === 0} onClick={() => move(index, -1)}>↑</GhostButton>
            <GhostButton ariaLabel="下移" disabled={index === draft.entries.length - 1} onClick={() => move(index, 1)}>↓</GhostButton>
            <GhostButton danger onClick={() => update({ entries: draft.entries.filter((_, i) => i !== index) })}>移除</GhostButton>
          </li>
        ))}
      </ol>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Select aria-label="加入设计系统" value={adding} onChange={event => setAdding(event.target.value)}>
          <option value="">选择要加入的设计系统…</option>
          {data.available_systems.filter(item => !draft.entries.some(entry => entry.system_id === item.id)).map(item => <option key={item.id} value={item.id}>{item.name}（{originLabel[item.origin] ?? item.origin}）</option>)}
        </Select>
        <GhostButton disabled={!adding || draft.entries.length >= 10} onClick={() => { update({ entries: [...draft.entries, { system_id: adding, role: "full" }] }); setAdding(""); }}>加入栈顶</GhostButton>
      </div>
      <label className="mt-2 block text-xs">钉选（每行一条：「单元 &lt;单元 id&gt; = &lt;设计系统 id&gt;」「Token &lt;名称&gt; = &lt;设计系统 id&gt;」或「版本 &lt;单元 id&gt; = &lt;版本号&gt;」指定历史版本）
        <TextArea rows={3} value={pins} onChange={event => { setMsg(""); setPins(event.target.value); }} />
      </label>
      {data.stage_style && <StageStylePicker key={projectId} projectId={projectId} current={data.stage_style}/> }
      {parsed.error ? <p role="alert" className="text-xs">{parsed.error}</p> : null}
      {dirty && preview.isError ? <p role="alert" className="text-xs">{preview.error.message}</p> : null}
      {resolution ? <div className="mt-2 text-xs">
        <p>{dirty ? "预览" : "当前"}：{resolution.layers.map(layer => layer.system_id).join(" → ") || "（空）"} · 生效单元 {resolution.unit_counts.active} · 覆盖 {resolution.unit_counts.overridden} · 互斥停用 {resolution.unit_counts.disabled} · Token {resolution.tokens.merged}（被覆盖 {resolution.tokens.overridden.length}）</p>
        {resolution.primary_system_id ? <p style={{ color: "var(--dim)" }}>视觉基础以「{nameOf(resolution.primary_system_id)}」为准</p> : null}
        {resolution.warnings.length ? <ul style={{ color: "var(--danger, #c0392b)" }}>{resolution.warnings.map(item => <li key={item}>⚠ {item}</li>)}</ul> : null}
        {shown && shown.selected_units.length ? <details>
          <summary className="cursor-pointer">按项目文本命中的单元（{shown.selected_units.length}）{shown.review_pending.length ? <Badge tone="danger">待复核 {shown.review_pending.length}</Badge> : null}</summary>
          <ul style={{ color: "var(--dim)" }}>{shown.selected_units.map(unit => <li key={unit.system_id + unit.id}>{unit.id}@{unit.version}（{unit.system_id}，{unit.status}{unit.production_ready ? "，生产就绪" : ""}）· {unit.matched_by.join("、")}</li>)}</ul>
        </details> : null}
        {resolution.conflicts.length ? <details>
          <summary className="cursor-pointer">冲突报告（{resolution.conflicts.length}）</summary>
          <ul style={{ color: "var(--dim)" }}>{resolution.conflicts.slice(0, 200).map((item, index) => <li key={index}>{item.unit_id}：{item.reason}{item.winner ? `（保留 ${item.winner}` : "（"}{item.loser ? `，停用或覆盖 ${item.loser}）` : "）"}</li>)}</ul>
        </details> : null}
      </div> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <PrimaryButton disabled={save.isPending || Boolean(parsed.error) || (!dirty && data.stored) || (dirty && !preview.isSuccess)} onClick={() => candidate && save.mutate(candidate)}>
          {save.isPending ? "正在保存…" : data.stored ? "保存栈" : "启用设计系统栈"}
        </PrimaryButton>
        {dirty ? <GhostButton onClick={() => { setDraft(data.stack); setPins(pinsText(data.stack)); }}>放弃修改</GhostButton> : null}
      </div>
      {msg ? <p role="status" className="mt-2 text-xs">{msg}</p> : null}
    </details>
  );
}
