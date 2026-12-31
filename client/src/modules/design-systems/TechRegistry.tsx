import "./techTree.css";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import { GhostButton, PrimaryButton, Select, TextArea, TextInput, useInvalidate } from "../../app/shared";
import { bumpPatch, errorText, StatusBadge } from "./shared";
import { labels, marker, moduleLines, reorder, roleOf, stages, moveStage, routeIssues, type Role } from "./techRecords";

type Row = { parents?: string[] } & Awaited<ReturnType<typeof api.listDesignUnits>>["units"][number];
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
  const registered = rows.filter(row => row.origin === "manifest" && roleOf(row));
  const branches = registered.filter(row => roleOf(row) === "branch");
  for (let i = 0; i < branches.length; i += 4) {
    await Promise.all(branches.slice(i, i+4).map(async row => {
      const { unit } = await api.getDesignUnit({ system_id: systemId, id: row.id });
      row.parents = unit.relations.uses;
    }));
  }
  return registered;
}

export type TechSelection = { id: string; creating?: Role } | null;
type TreeProps = Omit<Props, "inspect"> & { selection: TechSelection; select: (value: TechSelection) => void };

function useRegistry(systemId: string) {
  return useQuery({ queryKey: ["tech-registry", systemId], queryFn: () => loadRegistry(systemId) });
}

export function TechRegistry({ systemId, editable, selection, select: choose }: TreeProps) {
  const [search, setSearch] = useState("");
  const selected = selection?.id;
  const select = (id: string) => choose({id});
  const list = useRegistry(systemId);
  const rows = list.data ?? [];
  useEffect(() => { setSearch(""); }, [systemId]);
  if (list.isPending) return <p role="status">正在读取技术登记…</p>;
  if (list.isError) return <p role="alert">{errorText(list.error)} <GhostButton onClick={() => void list.refetch()}>重试</GhostButton></p>;
  const mains = rows.filter(r => roleOf(r) === "main");
  const branches = rows.filter(r => roleOf(r) === "branch");
  const orphan = branches.filter(r => !mains.some(m => r.parents?.includes(m.id)));
  const matches = (r: Row) => (r.name + " " + r.id).toLowerCase().includes(search.trim().toLowerCase());
  const routes = rows.filter(r => roleOf(r) === "route" && matches(r));
  const unlinked = orphan.filter(matches);
  const roots = mains.filter(root => matches(root) || branches.some(r => r.parents?.includes(root.id) && matches(r)));
  const hasMatches = !!(roots.length || unlinked.length || routes.length);
  const node = (r: Row) => <button key={r.id} type="button" aria-pressed={selected === r.id}
    onClick={() => select(r.id)}>{r.name}{r.status === "deprecated" && " · 停用"}</button>;
  return <details className="ft-registry" open>
    <summary>技术栈与技术路线</summary>
    <div className="ft-actions">
      <TextInput onKeyDown={e => { if (e.key === "Escape" && !e.nativeEvent.isComposing) setSearch(""); }} aria-label="搜索技术登记" placeholder="查找技术栈或路线" value={search} onChange={e => setSearch(e.target.value)} />
      {search && <GhostButton onClick={() => setSearch("")}>清除搜索</GhostButton>}
      {editable && (Object.keys(labels) as Role[]).map(kind =>
        <GhostButton key={kind} onClick={() => { setSearch(""); choose({ id: "", creating: kind }); }}>＋ {labels[kind]}</GhostButton>)}
    </div>
    {search.trim() && !hasMatches && <p role="status">没有匹配的技术栈或路线。</p>}
    {hasMatches && <div className="ft-layout">
    <nav aria-label="技术树">
      {!!roots.length && <h3>技术栈</h3>}
      {roots.map(root => {
        const children = branches.filter(r => r.parents?.includes(root.id) && (matches(root) || matches(r)));
        return <details key={root.id} open>
          <summary>{root.name} · {children.length}{root.status === "deprecated" && " · 停用"}</summary>
          <div className="ft-children">
            <button type="button" aria-pressed={selected === root.id} onClick={() => select(root.id)}>主栈详情 · {root.version}</button>
            {children.map(node)}
          </div>
        </details>;
      })}
      {!!unlinked.length && <><h3>待关联分支</h3>{unlinked.map(node)}</>}
      {!!routes.length && <h3>技术路线</h3>}
      {routes.map(node)}
    </nav>
    </div>}
  </details>;
}

export function TechDetail({systemId, editable, selection, select: choose, inspect}: TreeProps & Pick<Props,"inspect">) {
  const selected = selection?.id ?? "";
  const creating = selection?.creating;
  const [notice,setNotice] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const list = useRegistry(systemId);
  const rows = list.data ?? [];
  const current = rows.find(r => r.id === selected);
  const role = creating ?? (current && roleOf(current));
  const record = useQuery({
    queryKey: ["unit-manifest", systemId, selected, current?.content_hash],
    queryFn: () => api.getUnitManifest({ system_id: systemId, id: selected }), enabled: !!current,
  });
  const select = (id: string) => choose(id ? {id} : null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 899px)").matches)
      container.current?.scrollIntoView({block:"start"});
  }, [selected, creating]);
  return <div ref={container} className="ft-content">
    {notice && <p role="status">{notice}</p>}
    {list.isError && <p role="alert">{errorText(list.error)}</p>}
    {selected && record.isError && <p role="alert">{errorText(record.error)}</p>}
    {selected && !current && list.isSuccess && !list.isFetching && <p>未找到这条登记，请重新选择。</p>}
    {selected && current && record.isPending && <p role="status">读取登记详情…</p>}
    {!notice && role && (creating || record.data) && <Editor key={creating ?? record.data?.content_hash ?? selected}
      systemId={systemId} role={role} rows={rows} current={current}
      existing={creating ? undefined : record.data} editable={editable}
      done={select} saved={async id => {
        const refreshed = await list.refetch();
        if (refreshed.isError || !refreshed.data?.some(row => row.id === id)) {
          setNotice("已写入登记，但列表尚未同步。请刷新页面核对，避免重复提交。");
          return;
        }
        select(id);
      }} inspect={inspect} />}
  </div>;
}

function Editor({ systemId, rows, current, existing, role, done, saved, editable, inspect }: Props & {
  rows: Row[]; current?: Row; existing?: RecordData; role: Role; saved: (id: string) => Promise<void>; done: (id: string) => void;
}) {
  // Keep the hash from the same snapshot as the draft, even after a background refresh.
  const [snapshot] = useState(existing);
  const [editing, setEditing] = useState(!snapshot);
  const original = editing ? snapshot : existing;
  const old = original && Object.fromEntries(Object.entries(original.manifest)
    .filter(([key]) => !["schema", "status", "production_ready", "status_history"].includes(key))) as unknown as Draft;

  const [name, setName] = useState(old?.name ?? "");
  const [description, setDescription] = useState(old?.description ?? "");
  const [ids, setIds] = useState<string[]>(old?.relations?.uses ?? []);
  const stored = old?.body?.tech_modules;
  const [modules, setModules] = useState<string>(Array.isArray(stored) ? stored.join("\n") : "");
  const route = role === "route";
  const issues: string[] = route ? routeIssues(ids, rows) : [];
  if (name.trim() && rows.some(row => row.id !== old?.id && roleOf(row) === role && (role !== "branch" || row.parents?.some(id => ids.includes(id))) && row.name.trim() === name.trim()))
    issues.push("同类登记中已有此名称，请换一个名称");
  const roots = rows.filter(r => roleOf(r) === "main" && r.status !== "deprecated");
  const groups = stages(ids, rows);
  if (role === "branch" && !ids.some(id => roots.some(r => r.id === id)))
    issues.push("请选择至少一个所属主栈");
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
    onSuccess: async result => { invalidate(); await saved(result.id); setEditing(false); },
  });
  const title = (id: string) => rows.find(r => r.id === id)?.name ?? id;
  return <section className="design-admin-form border-t pt-3">
    <div className="flex flex-wrap items-center gap-2">
      <strong>{labels[role]} · {old?.name ?? "新登记"}</strong>
      {current && <StatusBadge status={current.status} />}
      {old && !editing && <>
        {editable && original?.editable && <GhostButton onClick={() => { setEditing(true); }}>编辑登记</GhostButton>}
        <GhostButton onClick={() => inspect(old.id)}>详情、版本与状态</GhostButton>
      </>}
    </div>
    {editing ? <>
      {route && !roots.length && <p role="status">请先在当前设计系统中登记主技术栈，再创建路线。</p>}
      <TextInput aria-label="登记名称" placeholder="名称" maxLength={120} value={name} onChange={e => setName(e.target.value)} />
      <TextArea aria-label="用途与步骤" placeholder={route ? "适用片种、制作顺序、输入和交付物" : "适用条件、限制与说明"}
        maxLength={2000} value={description} onChange={e => setDescription(e.target.value)} />
    </> : <p className="whitespace-pre-wrap">{description || "未填写说明"}</p>}
    {role === "branch" && <div className="ft-parents">
      <strong>所属主栈</strong>
      {editing ? roots.map(r => <label key={r.id}>
        <input type="checkbox" checked={ids.includes(r.id)} disabled={ids.length >= 40 && !ids.includes(r.id)}
          onChange={e => setIds(e.target.checked ? [...ids,r.id] : ids.filter(id => id !== r.id))} /> {r.name}
      </label>) : ids.map(id => <GhostButton key={id} onClick={() => done(id)}>{title(id)}</GhostButton>)}
      {editing && ids.filter(id => !roots.some(r => r.id === id)).map(id =>
        <GhostButton key={id} onClick={() => setIds(ids.filter(x => x !== id))}>移除无效关联 · {title(id)}</GhostButton>)}
    </div>}
    {route ? <>
      {groups.map((group, i) => {
        const root = group[0]!;
        const replace = (next: string[]) => setIds(groups.flatMap((g,j) => j === i ? next : g));
        return <section key={root} className="ft-stage">
          <div className="ft-actions">
            <b>{String(i+1).padStart(2,"0")}</b>
            <strong>{title(root)}</strong>
            {editing ? <>
              <GhostButton disabled={!i} onClick={() => setIds(moveStage(groups,i,-1))}>前移</GhostButton>
              <GhostButton disabled={i === groups.length-1} onClick={() => setIds(moveStage(groups,i,1))}>后移</GhostButton>
              <GhostButton onClick={() => replace([])}>移出整组</GhostButton>
            </> : <GhostButton onClick={() => done(root)}>查看主栈</GhostButton>}
          </div>
          <div className="ft-children">
            {group.slice(1).map((id,k) => <div key={id} className="ft-actions">
              {editing ? <>
                <span>{title(id)}</span>
                <GhostButton disabled={!k} onClick={() => replace(reorder(group,k+1,-1))}>上移</GhostButton>
                <GhostButton disabled={k+2 === group.length} onClick={() => replace(reorder(group,k+1,1))}>下移</GhostButton>
                <GhostButton onClick={() => replace(group.filter(x => x !== id))}>移出</GhostButton>
              </> : <GhostButton onClick={() => done(id)}>{title(id)}</GhostButton>}
            </div>)}
            {editing && <Select aria-label={"添加分支到"+title(root)} value="" disabled={ids.length >= 40}
              onChange={e => { if (e.target.value) replace([...group,e.target.value]); }}>
              <option value="">＋ 添加所属分支</option>
              {rows.filter(r => r.parents?.includes(root) && !ids.includes(r.id) && r.status !== "deprecated")
                .map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>}
          </div>
        </section>;
      })}
      {editing && <Select aria-label="添加主技术栈" disabled={ids.length >= 40} value=""
        onChange={e => { if (e.target.value) setIds([...ids,e.target.value]); }}>
        <option value="">＋ 添加主栈阶段</option>
        {roots.filter(r => !ids.includes(r.id)).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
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
