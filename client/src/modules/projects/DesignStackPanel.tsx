// 项目设计系统栈（综合体第 4 期）：多套设计系统有序叠加，靠下的（列表后面）优先；每项可选用法；可钉选单元或 Token 的来源。
// 编辑时实时预览合并结果和冲突报告；互斥冲突只警告，不阻止保存或建执行单。
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { stackRoleLabels, type DesignStackInput } from "../../../../shared/design-stack";
import { api } from "../../api";
import { Badge, Chip, GhostButton, PrimaryButton, Select, TextArea, useInvalidate } from "../../app/shared";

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
    mutationFn: (stack: DesignStackInput | null) => api.setProjectDesignStack({ project_id: projectId, expected_version: query.data!.version, stack }),
    onSuccess: result => {
      setMsg(result.version ? `已保存栈 v${result.version}${result.warnings.length ? `，有 ${result.warnings.length} 条警告` : ""}` : "已删除设计系统栈，回到单选设计系统");
      setDraft(null);
      invalidate();
    },
    onError: error => setMsg(`保存失败：${String(error)}`),
  });
  if (query.isPending || !draft) return <p className="text-xs" style={{ color: "var(--dim)" }}>正在读取设计系统栈…</p>;
  if (query.isError) return <p role="alert" className="text-xs">{query.error.message}</p>;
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
    <details className="mt-3 rounded-md border p-3" style={{ borderColor: "var(--border)" }} open={data.stored || undefined}>
      <summary className="cursor-pointer text-sm">
        设计系统栈（多套叠加）{data.stored ? <Badge tone="accent">已启用 v{data.version}</Badge> : <span className="ml-2 text-xs" style={{ color: "var(--dim)" }}>未启用，当前按上面的单选设计系统</span>}
      </summary>
      <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>从上到下叠加，越靠下优先级越高；同 id 单元和同名 Token 以靠下的为准。互斥的单元只警告，自动保留靠下或钉选的一方。</p>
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
        {data.stored ? <GhostButton danger disabled={save.isPending} onClick={() => save.mutate(null)}>停用栈，回到单选</GhostButton> : null}
      </div>
      {msg ? <p role="status" className="mt-2 text-xs">{msg}</p> : null}
    </details>
  );
}
