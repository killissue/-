import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api } from "../../api";
import { GhostButton, PrimaryButton, Select, TextArea, TextInput, useInvalidate } from "../../app/shared";
import { bumpPatch, errorText, StatusBadge } from "./shared";
import { labels, marker, moduleLines, reorder, roleOf, routeIssues, type Role } from "./techRecords";

type Row = Awaited<ReturnType<typeof api.listDesignUnits>>["units"][number];
type RecordData = Awaited<ReturnType<typeof api.getUnitManifest>>;
type Draft = Parameters<typeof api.intakeUnit>[0]["unit"];
type Props = { systemId: string; editable: boolean; inspect: (id: string) => void };

async function loadRegistry(systemId: string) {
  const rows: Row[] = [];
  for (;;) {
    const page = await api.listDesignUnits({ system_id: systemId, query: marker,
      kind: "recipe", resource_kind: null, limit: 200, offset: rows.length });
    rows.push(...page.units);
    if (!page.units.length || rows.length >= page.total) break;
  }
  return rows.filter(row => row.origin === "manifest" && roleOf(row));
}

export function TechRegistry({ systemId, editable, inspect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [creating, setCreating] = useState<Role>();
  const list = useQuery({ queryKey: ["tech-registry", systemId], queryFn: () => loadRegistry(systemId) });
  const record = useQuery({
    queryKey: ["unit-manifest", systemId, selected, list.data?.find(r => r.id === selected)?.content_hash],
    queryFn: () => api.getUnitManifest({ system_id: systemId, id: selected }), enabled: !!selected,
  });
  const rows = list.data ?? [];
  const current = rows.find(r => r.id === selected);
  const select = (id: string) => { setNotice(""); setCreating(undefined); setSelected(id); };
  const role = creating ?? (current && roleOf(current));
  if (list.isPending) return <p role="status">正在读取技术登记…</p>;
  if (list.isError) return <p role="alert">{errorText(list.error)}</p>;
  return <div ref={container} className="design-admin-form" style={{fontSize: 14, overflowWrap: "anywhere"}}>
    <p>当前系统 · {systemId}　登记仅用于管理，不会执行工具或更改项目。</p>
    <TextInput aria-label="搜索技术登记" placeholder="按名称或编号查找" value={search} onChange={e => setSearch(e.target.value)} />
    {(Object.keys(labels) as Role[]).map(kind => {
      const group = rows.filter(r => roleOf(r) === kind && (r.name + " " + r.id).toLowerCase().includes(search.trim().toLowerCase()));
      return <section key={kind} className="flex flex-wrap items-center gap-2">
        <strong>{labels[kind]}（{group.length}）</strong>
        {editable && <GhostButton onClick={() => { setNotice(""); setSelected(""); setCreating(kind); }}>登记{labels[kind]}</GhostButton>}
        {group.map(r => <button type="button" className="app-button" key={r.id} aria-pressed={selected === r.id}
          onClick={() => select(r.id)}>{r.name} · {r.version}{r.status === "deprecated" && " · 停用"}</button>)}
      </section>;
    })}
    {notice && <p role="status">{notice}</p>}
    {selected && record.isError && <p role="alert">{errorText(record.error)}</p>}
    {selected && record.isPending && <p role="status">读取登记详情…</p>}
    {role && (creating || record.data) && <Editor key={creating ?? selected}
      systemId={systemId} role={role} rows={rows} current={current}
      existing={creating ? undefined : record.data} editable={editable}
      done={select} saved={() => {
        select(""); setSearch(""); setNotice("登记已保存，可从上方列表查看。"); void list.refetch();
      }} inspect={id => { container.current?.closest("dialog")?.close(); inspect(id); }} />}
  </div>;
}

function Editor({ systemId, rows, current, existing, role, done, saved, editable, inspect }: Props & {
  rows: Row[]; current?: Row; existing?: RecordData; role: Role; saved: () => void; done: (id: string) => void;
}) {
  // Keep the hash from the same snapshot as the draft, even after a background refresh.
  const [original] = useState(existing);
  const old = original && Object.fromEntries(Object.entries(original.manifest)
    .filter(([key]) => !["schema", "status", "production_ready", "status_history"].includes(key))) as unknown as Draft;
  const [editing, setEditing] = useState(!original);
  const [name, setName] = useState(old?.name ?? "");
  const [description, setDescription] = useState(old?.description ?? "");
  const [ids, setIds] = useState<string[]>(old?.relations?.uses ?? []);
  const stored = old?.body?.tech_modules;
  const [modules, setModules] = useState<string>(Array.isArray(stored) ? stored.join("\n") : "");
  const route = role === "route";
  const issues: string[] = route ? routeIssues(ids, rows) : [];
  if (name.trim() && rows.some(row => row.id !== old?.id && roleOf(row) === role && row.name.trim() === name.trim()))
    issues.push("同类登记中已有此名称，请换一个名称");
  const invalidate = useInvalidate();
  const capabilities = useQuery({ queryKey: ["tech-capabilities"], queryFn: () => api.listCapabilities({}), enabled: editing && !route });
  const save = useMutation({
    mutationFn: async () => {
      const unit: Draft = {
        ...(old ?? { id: "recipes/tech-" + Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2,"0")).join(""), kind: "recipe" as const,
          source: { origin: "自制", url: "", license: "自制", attribution: "" }, tags: [marker, labels[role]], triggers: [], checks: [] }),
        version: old ? bumpPatch(old.version) : "1.0.0", name: name.trim(), description: description.trim(),
        relations: { conflicts: [], supersedes: [], ...old?.relations, uses: ids },
        body: { ...old?.body, ...(route ? {} : { tech_modules: moduleLines(modules) }) },
      };
      const args = { system_id: systemId, unit, files: [], reason: "登记维护 · " + labels[role] };
      return original ? api.updateUnit({ ...args, expected_hash: original.content_hash }) : api.intakeUnit(args);
    },
    onSuccess: () => { invalidate(); saved(); },
  });
  const title = (id: string) => rows.find(r => r.id === id)?.name ?? id;
  return <section className="design-admin-form border-t pt-3">
    <div className="flex flex-wrap items-center gap-2">
      <strong>{labels[role]} · {old?.name ?? "新登记"}</strong>
      {current && <StatusBadge status={current.status} />}
      {old && !editing && <>
        {editable && original?.editable && <GhostButton onClick={() => setEditing(true)}>编辑登记</GhostButton>}
        <GhostButton onClick={() => inspect(old.id)}>详情、版本与状态</GhostButton>
      </>}
    </div>
    {editing ? <>
      <TextInput aria-label="登记名称" placeholder="名称" maxLength={120} value={name} onChange={e => setName(e.target.value)} />
      <TextArea aria-label="用途与步骤" placeholder={route ? "适用片种、制作顺序、输入和交付物" : "适用条件、限制与说明"}
        maxLength={2000} value={description} onChange={e => setDescription(e.target.value)} />
    </> : <p className="whitespace-pre-wrap">{description || "未填写说明"}</p>}
    {route ? <>
      {editing && <Select aria-label="路线主技术栈" value={ids[0] ?? ""}
        onChange={e => setIds([e.target.value, ...ids.slice(1)])}>
        <option value="">选择主技术栈</option>
        {rows.filter(r => roleOf(r) === "main" && r.status !== "deprecated").map(r => <option key={r.id} value={r.id}>{r.name} · {r.version}</option>)}
      </Select>}
      {ids.map((id, i) => <div key={id} className="flex flex-wrap items-center gap-2">
        <span>{i ? "分支 " + i : "主栈"} · {title(id)}</span>
        {editing && i > 0 && <>
          <GhostButton disabled={i === 1} onClick={() => setIds(reorder(ids,i,-1))}>上移</GhostButton>
          <GhostButton disabled={i === ids.length - 1} onClick={() => setIds(reorder(ids,i,1))}>下移</GhostButton>
          <GhostButton onClick={() => setIds(ids.filter(x => x !== id))}>移出路线</GhostButton>
        </>}
        {!editing && rows.some(r => r.id === id) && <GhostButton onClick={() => done(id)}>查看技术栈</GhostButton>}
      </div>)}
      {editing && <Select aria-label="追加分支技术栈" disabled={!ids[0] || ids.length >= 40} value=""
        onChange={e => { if (e.target.value) setIds([...ids, e.target.value]); }}>
        <option value="">追加分支技术栈（可选）</option>
        {rows.filter(r => roleOf(r) === "branch" && r.status !== "deprecated" && !ids.includes(r.id))
          .map(r => <option key={r.id} value={r.id}>{r.name} · {r.version}</option>)}
      </Select>}

    </> : editing ? <>
      <Select aria-label="从能力库添加模块" value="" onChange={e => setModules(moduleLines(modules + "\n" + e.target.value).join("\n"))}>
        <option value="">从能力库添加模块（可选）</option>
        {capabilities.data?.capabilities.map(c => <option key={c.id} value={c.slug + "@" + c.version}>{c.name} · {c.slug} · {c.version}</option>)}
      </Select>
      {capabilities.isError && <p role="alert">能力库读取失败，仍可手动登记。</p>}
      <TextArea aria-label="技术模块" placeholder="每行一项，可填写模块、版本或技术参数" value={modules} onChange={e => setModules(e.target.value)} />
    </> : <p className="whitespace-pre-wrap">{modules || "暂未登记模块"}</p>}
    {issues.map((s, i) => <p role="alert" key={i}>{s}</p>)}
    {editing && <div className="flex gap-2">
      <PrimaryButton disabled={save.isPending || !name.trim() || !!issues.length} onClick={() => save.mutate()}>保存登记</PrimaryButton>
      <GhostButton disabled={save.isPending} onClick={() => done("")}>取消</GhostButton>
    </div>}
    {save.isError && <p role="alert">{errorText(save.error)}</p>}
  </section>;
}
