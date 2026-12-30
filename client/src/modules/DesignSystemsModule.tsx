import { TechRegistry, TechDetail, type TechSelection } from "./design-systems/TechRegistry";
import { ProjectPopup } from "./ProjectPopup";
import { DesignStackPanel } from "./projects/DesignStackPanel";
// 设计系统管理界面（综合体第 5 期）：左边系统列表，中间系统信息与分层单元，右边单元详情、证据、版本。
// 上游设计系统只读，可派生；core、自建、派生系统可编辑、吸纳单元；自建和派生可删除。
import { resourceKinds } from "../../../shared/design-resources.mjs";
import { designResourceKindSchema } from "../../../shared/design-resource-kind";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Badge, Chip, EmptyNote, GhostButton, PrimaryButton, Select, TextInput, useInvalidate } from "../app/shared";
import { errorText, KIND_LABEL, ORIGIN_LABEL, StatusBadge } from "./design-systems/shared";
import { UnitDetail } from "./design-systems/UnitDetail";
import { UnitEditor } from "./design-systems/UnitEditor";
import "./design-systems/design-admin.css";

type Catalog = Awaited<ReturnType<typeof api.listDesignSystemCatalog>>["systems"][number];
const GROUPS: { key: string; label: string; match: (system: Catalog) => boolean }[] = [
  { key: "mine", label: "我的", match: system => system.origin === "user" || system.origin === "fork" },
  { key: "core", label: "核心", match: system => system.origin === "core" },
  { key: "official", label: "官方", match: system => system.origin === "vendored" && system.badge === "official" },
  { key: "base", label: "底座", match: system => system.origin === "vendored" && system.badge === "base" },
  { key: "vendored", label: "其他上游", match: system => system.origin === "vendored" && system.badge !== "official" && system.badge !== "base" },
];
const PAGE = 100;

function CreateSystemForm({ sourceId, onDone }: { sourceId: string | null; onDone: (id: string) => void }) {
  const invalidate = useInvalidate();
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [parents, setParents] = useState("core");
  const save = useMutation({
    mutationFn: async () => sourceId
      ? await api.forkDesignSystem({ source_id: sourceId, id: id.trim(), name: name.trim() })
      : await api.createDesignSystem({ id: id.trim(), name: name.trim(), extends: parents.split(/[、,，\s]+/).map(item => item.trim()).filter(Boolean) }),
    onSuccess: result => { invalidate(); onDone(result.id); },
  });
  return (
    <div className="design-admin-form">
      <p className="text-xs" style={{ color: "var(--dim)" }}>{sourceId ? `从「${sourceId}」派生：新系统继承它，加同 id 单元即可覆盖，不改源系统。` : "新建自建设计系统，默认继承 core；可继承上游系统使用其 Token 和 DESIGN.md。"}</p>
      <TextInput aria-label="系统 id" placeholder="id（小写字母、数字、点、下划线、连字符）" value={id} maxLength={80} onChange={event => setId(event.target.value)} />
      <TextInput aria-label="名称" placeholder="名称" value={name} maxLength={120} onChange={event => setName(event.target.value)} />
      {sourceId ? null : <TextInput aria-label="继承" placeholder="继承的设计系统，用逗号分隔" value={parents} onChange={event => setParents(event.target.value)} />}
      {save.error ? <p role="alert" className="text-xs">{errorText(save.error)}</p> : null}
      <div className="flex gap-2">
        <PrimaryButton disabled={!id.trim() || !name.trim() || save.isPending} onClick={() => save.mutate()}>{sourceId ? "派生" : "新建"}</PrimaryButton>
        <GhostButton onClick={() => onDone("")}>取消</GhostButton>
      </div>
    </div>
  );
}

function SystemPanel({ system, onSelectUnit, selectedUnit, onDeleted, technology }: { technology: React.ReactNode; system: Catalog; onSelectUnit: (id: string) => void; selectedUnit: string; onDeleted: () => void }) {
  const invalidate = useInvalidate();
  const info = useQuery({ queryKey: ["design-system", system.id], queryFn: () => api.getDesignSystem({ id: system.id }) });
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [mode, setMode] = useState<"" | "edit" | "intake" | "delete">("");
  const [name, setName] = useState("");
  const [version, setVersion] = useState("");
  const [parents, setParents] = useState("");
  const resourceKind = kind.startsWith("resource:") ? designResourceKindSchema.parse(kind.slice(9)) : undefined;
  const units = useQuery({
    queryKey: ["design-units", system.id, kind, status, query, offset],
    queryFn: () => api.listDesignUnits({
      system_id: system.id, query, limit: PAGE, offset,
      ...(resourceKind ? { resource_kind: resourceKind } : kind ? { kind: kind as Parameters<typeof api.listDesignUnits>[0]["kind"], resource_kind: null } : {}),
      ...(status ? { status: status as Parameters<typeof api.listDesignUnits>[0]["status"] } : {}),
    }),
  });
  const update = useMutation({
    mutationFn: () => api.updateDesignSystem({ id: system.id, expected_hash: info.data!.manifest_hash, patch: {
      ...(name.trim() && name.trim() !== system.name ? { name: name.trim() } : {}),
      ...(version.trim() && version.trim() !== system.version ? { version: version.trim() } : {}),
      extends: parents.split(/[、,，\s]+/).map(item => item.trim()).filter(Boolean),
    } }),
    onSuccess: () => { setMode(""); invalidate(); },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteDesignSystem({ id: system.id, expected_hash: info.data!.manifest_hash }),
    onSuccess: () => { invalidate(); onDeleted(); },
  });
  const data = info.data;
  const grouped = new Map<string, NonNullable<typeof units.data>["units"]>();
  for (const unit of units.data?.units ?? []) {
    const group = unit.resource_kind ? `resource:${unit.resource_kind}` : unit.kind;
    const items = grouped.get(group);
    if (items) items.push(unit);
    else grouped.set(group, [unit]);
  }
  const total = units.data?.total ?? 0;
  return (
    <div className="grid gap-3">
      <header>
        <h3 className="font-display text-lg font-bold">{system.name}</h3>
        <p className="text-xs" style={{ color: "var(--dim)" }}>
          {system.id} · {ORIGIN_LABEL[system.origin]}{system.version ? ` · ${system.version}` : ""}
          {data ? ` · 继承链 ${data.chain.join(" → ")}` : ""}{data?.forked_from ? ` · 派生自 ${data.forked_from.id} ${data.forked_from.version}` : ""}
        </p>
        <div className="mt-1 flex flex-wrap gap-1">
          {system.used_by_projects.length ? <Chip>被 {system.used_by_projects.length} 个项目使用</Chip> : null}
          {system.issue_count ? <Badge tone="danger">扫描问题 {system.issue_count}</Badge> : null}
          {data?.exclude.length ? <Chip>排除 {data.exclude.length} 个单元</Chip> : null}
        </div>
      </header>
      {data?.issues.length ? <ul className="text-xs" style={{ color: "var(--danger, #c0392b)" }}>{data.issues.map(issue => <li key={issue}>⚠ {issue}</li>)}</ul> : null}
      <div className="flex flex-wrap gap-2">
        {system.editable ? <>
          <GhostButton onClick={() => { setName(system.name); setVersion(system.version); setParents((data?.extends ?? system.extends).join(", ")); setMode(mode === "edit" ? "" : "edit"); }}>编辑</GhostButton>
          <GhostButton onClick={() => setMode(mode === "intake" ? "" : "intake")}>添加到此系统</GhostButton>
        </> : <span className="text-xs" style={{ color: "var(--dim)" }}>可基于此上游系统新建一套，再编辑新系统。</span>}
        {system.origin === "user" || system.origin === "fork" ? <GhostButton danger onClick={() => setMode(mode === "delete" ? "" : "delete")}>删除</GhostButton> : null}
      </div>
      {technology}
      {mode === "edit" ? <div className="design-admin-form">
        <TextInput aria-label="名称" value={name} onChange={event => setName(event.target.value)} />
        <TextInput aria-label="版本" placeholder="版本号（只能提高）" value={version} onChange={event => setVersion(event.target.value)} />
        <TextInput aria-label="继承" placeholder="继承的设计系统，用逗号分隔" value={parents} onChange={event => setParents(event.target.value)} />
        {update.error ? <p role="alert" className="text-xs">{errorText(update.error)}</p> : null}
        <div className="flex gap-2"><PrimaryButton disabled={update.isPending || !data} onClick={() => update.mutate()}>保存</PrimaryButton><GhostButton onClick={() => setMode("")}>取消</GhostButton></div>
      </div> : null}
      {mode === "intake" ? <UnitEditor systemId={system.id} onDone={id => { setMode(""); if (id) onSelectUnit(id); }} /> : null}
      {mode === "delete" ? <div className="flex flex-wrap items-center gap-2 text-xs">
        <span>删除「{system.name}」及其全部单元？被继承或被项目使用时会拒绝。</span>
        <GhostButton danger disabled={remove.isPending || !data} onClick={() => remove.mutate()}>确认删除</GhostButton>
        <GhostButton onClick={() => setMode("")}>取消</GhostButton>
        {remove.error ? <p role="alert">{errorText(remove.error)}</p> : null}
      </div> : null}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <TextInput aria-label="搜索单元" placeholder="搜索单元（id、名称、标签、触发词）" value={query} onChange={event => { setQuery(event.target.value); setOffset(0); }} />
        <Select aria-label="单元类型" value={kind} onChange={event => { setKind(event.target.value); setOffset(0); }}>
          <option value="">全部类型</option>
          <optgroup label="设计单元">
            {Object.entries(KIND_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </optgroup>
          <optgroup label="设计资料库">
            {Object.entries(resourceKinds).map(([key, label]) => <option key={key} value={`resource:${key}`}>{label}</option>)}
          </optgroup>
        </Select>
        <Select aria-label="单元状态" value={status} onChange={event => { setStatus(event.target.value); setOffset(0); }}>
          <option value="">全部状态</option><option value="candidate">未验证</option><option value="verified">有验收证据</option><option value="deprecated">已废弃</option>
        </Select>
        <span style={{ color: "var(--dim)" }}>{units.isPending ? "读取中…" : `${total} 个自有单元`}</span>
      </div>
      {units.isError ? <p role="alert" className="text-xs">{units.error.message}</p> : null}
      {units.isSuccess && !total ? <EmptyNote>{system.origin === "vendored" ? "上游设计系统只提供 Token 和 DESIGN.md，单元从继承的 core 获得。" : "还没有单元。"}</EmptyNote> : null}
      {[...grouped.entries()].map(([group, items]) => <section key={group} className="design-admin-section">
        <h4>{items[0]?.resource_kind ? resourceKinds[items[0].resource_kind] : (KIND_LABEL[group] ?? group)}（{items.length}）</h4>
        <ul className="design-admin-units">
          {items.map(unit => <li key={unit.id}>
            <button type="button" aria-current={unit.id === selectedUnit || undefined} onClick={() => onSelectUnit(unit.id)}>
              <span>{unit.name}{unit.resource_kind ? ` · ${resourceKinds[unit.resource_kind]}` : ""}</span>
              <span className="text-xs" style={{ color: "var(--dim)" }}> {unit.version} </span>
              <StatusBadge status={unit.status} />
              {unit.open_case_ids.length ? <Badge tone="danger">待复核</Badge> : null}
            </button>
          </li>)}
        </ul>
      </section>)}
      {total > PAGE ? <div className="flex gap-2 text-xs">
        <GhostButton disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>上一页</GhostButton>
        <span>{offset + 1}–{Math.min(total, offset + PAGE)} / {total}</span>
        <GhostButton disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>下一页</GhostButton>
      </div> : null}
    </div>
  );
}

export default function DesignSystemsModule({ project }: { project?: { id: number; name: string } }) {
  const catalog = useQuery({ queryKey: ["design-system-catalog"], queryFn: () => api.listDesignSystemCatalog({}) });
  const [selected, setSelected] = useState("core");
  const [unit, setUnit] = useState("");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState<"" | "new" | "fork">("");
  const systems = catalog.data?.systems ?? [];
  const current = systems.find(system => system.id === selected);
  const q = search.trim().toLowerCase();
  const visible = q ? systems.filter(system => [system.id, system.name, system.category].join(" ").toLowerCase().includes(q)) : systems;
  const [tech, setTech] = useState<TechSelection>(null);
  const showUnit = (id: string) => { setTech(null); setUnit(id); };
  const showTech = (value: TechSelection) => { setUnit(""); setTech(value); };
  const pick = (id: string) => { setSelected(id); showUnit(""); setCreating(""); };
  return (
    <section className="design-admin" aria-label="设计系统管理">
      {/* 视觉上不再重复显示“设计系统”（顶栏子选项本身已经是这个文字），但页面语义
         标题（heading 角色）必须保留，用 sr-only 只隐藏视觉呈现，不去掉语义结构。 */}
      <h2 className="sr-only">设计系统</h2>
      {project && <div className="motion-resource-toolbar">
        <ProjectPopup key={project.id} title="项目设计系统">
          <p>{project.name}</p>
          <DesignStackPanel projectId={project.id} />
        </ProjectPopup>
        <span>{project.name}</span>
      </div>}
      <div className="design-admin-layout ft-inline">
        <nav className="design-admin-list" aria-label="设计系统列表">
          <TextInput aria-label="搜索设计系统" placeholder="搜索设计系统" value={search} onChange={event => setSearch(event.target.value)} />
          <div className="mt-2 flex flex-wrap gap-2">
            <GhostButton onClick={() => setCreating(creating === "new" ? "" : "new")}>新建</GhostButton>
            {current ? <GhostButton onClick={() => setCreating(creating === "fork" ? "" : "fork")}>基于此系统新建（原系统不变）</GhostButton> : null}
          </div>
          {creating ? <CreateSystemForm sourceId={creating === "fork" ? selected : null} onDone={id => { setCreating(""); if (id) pick(id); }} /> : null}
          {catalog.isPending ? <p className="text-xs" role="status">正在读取…</p> : null}
          {catalog.isError ? <p role="alert" className="text-xs">{catalog.error.message}</p> : null}
          {GROUPS.map(group => {
            const items = visible.filter(group.match);
            if (!items.length) return null;
            return <details key={group.key} open={group.key !== "vendored" || Boolean(q) || undefined}>
              <summary className="cursor-pointer text-sm">{group.label}（{items.length}）</summary>
              <ul>
                {items.map(system => <li key={system.id}>
                  <button type="button" aria-current={system.id === selected || undefined} onClick={() => pick(system.id)}>
                    {system.color ? <span aria-hidden className="design-admin-swatch" style={{ background: system.color }} /> : null}
                    {system.name}
                    {system.unit_count ? <span className="text-xs" style={{ color: "var(--dim)" }}> · {system.unit_count}</span> : null}
                  </button>
                </li>)}
              </ul>
            </details>;
          })}
        </nav>
        <div className="design-admin-system">
          {current ? <SystemPanel key={current.id} system={current} selectedUnit={unit} onSelectUnit={showUnit}
            technology={<TechRegistry systemId={current.id} editable={current.editable} selection={tech} select={showTech} />} onDeleted={() => pick("core")} /> : catalog.isSuccess ? <EmptyNote>没有找到设计系统「{selected}」。</EmptyNote> : null}
        </div>
        <aside className="design-admin-unit" aria-label="单元详情">
          {tech && current ? <TechDetail key={current.id + (tech.id || tech.creating)} systemId={current.id}
            editable={current.editable} selection={tech} select={showTech} inspect={showUnit} /> : unit && current ? <UnitDetail key={`${current.id}/${unit}`} systemId={current.id} id={unit} systemEditable={current.editable} onRemoved={() => setUnit("")} /> : <EmptyNote>选择一个单元查看详情、证据和版本。</EmptyNote>}
        </aside>
      </div>
    </section>
  );
}
