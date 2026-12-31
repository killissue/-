// 由 App.tsx 迁出（前端拆分第 2 组，2026-11-23），逻辑未改。
import { switchPanel } from "../app/panelTransition";
import { CreationLabel } from "../CreationLabel";
import { DesignSystemSkills } from "./DesignSystemSkills";
import { usePreferences } from "../preferences";
import { api } from "../api";
import { useInlineEditor } from "../app/useInlineEditor";
import { Badge, CAP_STATUS_LABEL, type Capability, type CapStatus, EmptyNote, FACE_LABEL, FACES, Field, GhostButton, PrimaryButton, Select, TextArea, TextInput, useInvalidate } from "../app/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useId, useState } from "react";
import { builtInResourceKind, builtInSkillKind, builtInUnitRef, registeredSkillKind, capabilityCategoryOf, technicalRouteKind, type CapabilityCategory } from "../../../shared/skill-kind";
import { purposeFromTopics, ResourcePurpose } from "../ResourcePurpose";
import { favoriteFirst } from "../../../shared/library-ranking.mjs";
import { FavoriteButton, useCapabilityUsage, useLibraryFavorites } from "../library-favorites";

export const DesignResourceLibrary = lazy(() => import("../DesignResourceLibrary"));

export type CapFormState = {
  slug: string;
  name: string;
  description: string;
  version: string;
  repo_url: string;
  license: string;
  attribution: string;
  kind: string;
  inputs: string;
  outputs: string;
  notes: string;
  status: CapStatus;
  triggersText: string;
  checksText: string;
  faces: Record<string, string>; // face -> note（存在即勾选）
};

export const emptyCapForm: CapFormState = {
  slug: "",
  name: "",
  description: "",
  version: "",
  repo_url: "",
  license: "",
  attribution: "",
  kind: "",
  inputs: "",
  outputs: "",
  notes: "",
  status: "registered-manual",
  triggersText: "",
  checksText: "",
  faces: {},
};

const LciDiagnostics = lazy(() => import("../LciDiagnostics").then(m => ({ default: m.LciDiagnostics })));


export function CapabilitiesModule({ openResources = false }: { openResources?: boolean }) {
  const [view, setView] = useState<"registry" | "design">(openResources ? "design" : "registry");
  const { preferences } = usePreferences();
  const [debug, setDebug] = useState(preferences.default_run_intent === "pretrain" && !openResources);
  const [category, setCategory] = useState<CapabilityCategory>("all");
  const [visited, setVisited] = useState(() => new Set<CapabilityCategory>(openResources ? [] : ["all"]));
  function selectCategory(next: CapabilityCategory) {
    setVisited(previous => new Set(previous).add(next));
    setCategory(next);
  }
  useEffect(() => { if (openResources) setView("design"); }, [openResources]);
  return <div className="min-w-0">
    <div className="capability-view-bar">
      <div className="desk-switch" role="group" aria-label="能力与资料视图">
        {([{ key: "registry", label: "能力登记" }, { key: "design", label: "设计资料库" }] as const).map(item => (
          <button key={item.key} type="button" className="app-button"
            aria-pressed={view === item.key} onClick={event => {
              if (item.key === view) return;
              const body = event.currentTarget.closest(".capability-view-bar")?.parentElement;
              switchPanel(body ?? null, item.key === "design" ? "right" : "left", () => {
                if (item.key === "registry") selectCategory(category);
                setView(item.key);
              });
            }}>
            <CreationLabel target={item.key === "design" ? "resources" : "registry"}>{item.label}</CreationLabel>
          </button>
        ))}
      </div>
      <button type="button" className="capability-diagnostics-toggle" aria-expanded={debug} aria-label="调试工具 · 贡献诊断"
        aria-controls="capability-diagnostics" onClick={() => setDebug(!debug)}>
        <span aria-hidden="true">{debug ? "▾" : "▸"}</span> 调试工具<span className="diagnostics-label"> · 贡献诊断</span>
      </button>
    </div>
    <div id="capability-diagnostics" hidden={!debug} className="mb-4">
      {debug && <Suspense fallback={<p role="status">正在读取执行记录…</p>}><LciDiagnostics /></Suspense>}
    </div>
    {visited.size > 0 && <section aria-label="能力登记记录" hidden={view !== "registry"}>
      {/* 各分类保留各自的搜索词和未保存的登记草稿。 */}
      {[...visited].map(key => <div key={key} hidden={category !== key}>
        <CapabilityRegistry active={view === "registry" && category === key} category={key} onCategory={selectCategory} />
      </div>)}
    </section>}
    {view === "design" ? <Suspense fallback={<p role="status">正在打开设计资料库…</p>}>
      <DesignResourceLibrary />
    </Suspense> : null}
  </div>;
}

function CapabilityRegistry({ active, category, onCategory }: {
  active: boolean; category: CapabilityCategory; onCategory: (next: CapabilityCategory) => void;
}) {
  const skillsOnly = category === "skill";
  const routesOnly = category === "route";
  const invalidate = useInvalidate();
  const formId = useId();
  const [query, setQuery] = useState("");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const list = useQuery({
    enabled: active,
    queryKey: ["capabilities", query.trim()],
    queryFn: () => api.listCapabilities({ query: query.trim() }),
  });
  const allCaps: Capability[] = list.data?.capabilities ?? [];
  const favorites = useLibraryFavorites(active);
  const { stats: usageBySlug, compare } = useCapabilityUsage(active);
  const isFavorite = (item: Capability) => favorites.capabilities.has(item.id);
  const caps = favoriteFirst(allCaps.filter(item => (category === "all" || capabilityCategoryOf(item.kind) === category) &&
    (!onlyFavorites || isFavorite(item))), isFavorite, compare);

  const { editing, heading: editorHeading, open: openEditor, close: closeEditor } = useInlineEditor();
  const [form, setForm] = useState<CapFormState>(emptyCapForm);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [err, setErr] = useState("");

  const upsert = useMutation({
    mutationFn: async () =>
      await api.upsertCapability({
        id: typeof editing === "number" ? editing : undefined,
        slug: form.slug.trim(),
        name: form.name.trim(),
        description: form.description,
        version: form.version,
        repo_url: form.repo_url,
        license: form.license,
        attribution: form.attribution,
        kind: form.kind,
        interfaces: Object.entries(form.faces).map(([face, note]) => ({ face, note })),
        inputs: form.inputs,
        outputs: form.outputs,
        checks: form.checksText.split("\n").map((s) => s.trim()).filter(Boolean),
        triggers: form.triggersText.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
        status: form.status,
        notes: form.notes,
      }),
    onSuccess: () => {
      closeEditor();
      setErr("");
      invalidate();
    },
    onError: (e) => setErr(String(e)),
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteCapability({ id }),
    onSuccess: () => {
      setConfirmDelete(null);
      invalidate();
    },
  });

  const startEdit = (c: Capability, trigger: HTMLButtonElement) => {
    if (!openEditor(c.id, trigger)) return;
    const faces: Record<string, string> = {};
    for (const i of c.interfaces) faces[i.face] = i.note;
    setForm({
      slug: c.slug,
      name: c.name,
      description: c.description,
      version: c.version,
      repo_url: c.repo_url,
      license: c.license,
      attribution: c.attribution,
      kind: c.kind,
      inputs: c.inputs,
      outputs: c.outputs,
      notes: c.notes,
      status: c.status,
      triggersText: c.triggers.join("，"),
      checksText: c.checks.join("\n"),
      faces,
    });
    setErr("");
  };

  return (
    <div>
      <h2 className="sr-only">能力登记</h2>
      {routesOnly ? <p className="mb-3 text-sm" style={{ color: "var(--dim)" }}>技术路线是已登记的组合型能力；通过独立功能契约匹配，调用原本的工具与配方，不弄混画风或写稿 Skill。是否可执行仍须核对真实输入和环境。</p> : null}
      {skillsOnly ? <p className="mb-3 text-sm" style={{ color: "var(--dim)" }}>
        这里列出已登记的 Skill 和设计系统 Skill。逆向安装的风格可在设计资料库中查看。
      </p> : null}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-48 max-w-md"><TextInput
          onKeyDown={e => { if (e.key === "Escape" && !e.nativeEvent.isComposing) setQuery(""); }}
          aria-label="按关键词搜索能力"
          placeholder="按名称或触发关键词搜索"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        /></div>
        <div className="flex min-w-0 flex-auto items-stretch gap-2">
          <div className="min-w-0">
            <Select aria-label="能力分类" value={category}
              onChange={event => onCategory(event.target.value as CapabilityCategory)}>
              <option value="all">全部能力</option>
              <option value="skill">Skill</option>
              <option value="route">技术路线</option>
              <option value="other">功能能力</option>
            </Select>
          </div>
          <button type="button" className="app-button shrink-0" aria-pressed={onlyFavorites}
            title={onlyFavorites ? "取消收藏筛选" : "只显示已收藏的记录"}
            onClick={() => setOnlyFavorites(value => !value)}>收藏</button>
          <div className="ml-auto flex shrink-0">
            <PrimaryButton
              onClick={() => {
                openEditor("new");
                setForm(skillsOnly ? { ...emptyCapForm, kind: "skill", faces: { skill: "" } } : routesOnly ? { ...emptyCapForm, kind: technicalRouteKind, faces: { file: "", cli: "" } } : emptyCapForm);
                setErr("");
              }}
            >
              ＋ 登记新能力
            </PrimaryButton>
          </div>
        </div>
      </div>
      {(query || category !== "all" || onlyFavorites) && <div className="mb-3 flex items-center gap-2">
        {!list.isPending && !list.isError && !(onlyFavorites && (favorites.isError || favorites.isPending)) &&
          <span role="status">匹配 {caps.length} 项</span>}
        <button type="button" className="app-button" onClick={() => {
          setQuery(""); setOnlyFavorites(false); onCategory("all");
        }}>清除筛选</button>
      </div>}
      {list.isError && <p role="alert">能力列表读取失败。<button type="button" className="app-button" onClick={() => void list.refetch()}>重试</button></p>}
      {favorites.isError ? <p role="alert">收藏读取失败。<button type="button" className="app-button" onClick={() => void favorites.refetch()}>重试</button></p> : null}

      {editing !== null ? (
        <div
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--accent-dim)" }}
        >
          <h3 ref={editorHeading} tabIndex={-1} className="font-display mb-3 scroll-mt-4 text-lg font-bold">
            {editing === "new" ? "登记新能力" : "编辑能力记录"}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="名称（必填）">
              <TextInput aria-label="能力名称" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="标识 slug（必填）" hint="全系统寻址用，如 viz3d">
              <TextInput aria-label="能力 slug" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
            </Field>
            {skillsOnly ? <Field label="类型 kind">
              <Select aria-label="能力类型" value={form.kind.trim().toLowerCase()} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                <option value="skill">Skill</option>
                <option value="skill-pack">Skill 包</option>
              </Select>
            </Field> : <Field label="类型 kind" hint="technical-route / skill / skill-pack / mcp-server / cli / knowledge-base …">
              <TextInput aria-label="能力类型" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} />
            </Field>}
            <Field label="版本 / commit">
              <TextInput aria-label="能力版本" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} />
            </Field>
            <Field label="仓库地址">
              <TextInput aria-label="能力仓库地址" value={form.repo_url} onChange={(e) => setForm({ ...form, repo_url: e.target.value })} />
            </Field>
            <Field label="许可证">
              <TextInput aria-label="能力许可证" value={form.license} onChange={(e) => setForm({ ...form, license: e.target.value })} />
            </Field>
            <Field label="归属声明">
              <TextInput aria-label="能力归属声明" value={form.attribution} onChange={(e) => setForm({ ...form, attribution: e.target.value })} />
            </Field>
            <Field label="状态">
              <Select aria-label="能力状态" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as CapStatus })}>
                <option value="registered-manual">仅登记·手动调用</option>
                <option value="wired">{CAP_STATUS_LABEL.wired}</option>
              </Select>
            </Field>
          </div>
          <div className="mt-3">
            <Field label="简介">
              <TextArea aria-label="能力简介" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="输入格式">
              <TextArea aria-label="能力输入格式" rows={2} value={form.inputs} onChange={(e) => setForm({ ...form, inputs: e.target.value })} />
            </Field>
            <Field label="输出格式">
              <TextArea aria-label="能力输出格式" rows={2} value={form.outputs} onChange={(e) => setForm({ ...form, outputs: e.target.value })} />
            </Field>
            <Field label="触发关键词" hint="逗号分隔">
              <TextInput aria-label="能力触发关键词" value={form.triggersText} onChange={(e) => setForm({ ...form, triggersText: e.target.value })} />
            </Field>
            <Field label="备注">
              <TextInput aria-label="能力备注" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
          </div>
          <div className="mt-3">
            <Field label="验收法 checks" hint="一行一条">
              <TextArea aria-label="能力验收法" rows={3} value={form.checksText} onChange={(e) => setForm({ ...form, checksText: e.target.value })} />
            </Field>
          </div>
          <fieldset className="mt-3">
            <legend className="mb-1 text-sm" style={{ color: "var(--dim)" }}>
              接口面（可多选，各填一句调用说明）
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {FACES.map((face) => {
                const checked = face in form.faces;
                return (
                  <div
                    key={face}
                    className="flex items-center gap-2 rounded-md border px-3 py-2"
                    style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
                  >
                    <input
                      type="checkbox"
                      id={`${formId}-face-${face}`}
                      checked={checked}
                      onChange={(e) => {
                        const faces = { ...form.faces };
                        if (e.target.checked) faces[face] = "";
                        else delete faces[face];
                        setForm({ ...form, faces });
                      }}
                      className="h-5 w-5 shrink-0"
                    />
                    <label htmlFor={`${formId}-face-${face}`} className="shrink-0 text-sm font-semibold">
                      {FACE_LABEL[face]}
                    </label>
                    <input
                      aria-label={`${FACE_LABEL[face]}接口说明`}
                      placeholder="调用说明"
                      disabled={!checked}
                      value={form.faces[face] ?? ""}
                      onChange={(e) => setForm({ ...form, faces: { ...form.faces, [face]: e.target.value } })}
                      className="min-w-0 flex-1 rounded border px-2 py-1 text-sm disabled:opacity-40"
                      style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }}
                    />
                  </div>
                );
              })}
            </div>
          </fieldset>
          {err ? (
            <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>
              {err}
            </p>
          ) : null}
          <div className="mt-4 flex gap-2">
            <PrimaryButton
              disabled={!form.name.trim() || !form.slug.trim() || upsert.isPending}
              onClick={() => upsert.mutate()}
            >
              保存能力记录
            </PrimaryButton>
            <GhostButton onClick={closeEditor}>取消</GhostButton>
          </div>
        </div>
      ) : null}

      {skillsOnly ? <h3 className="mb-2 font-display text-base font-bold">已登记 Skill</h3> : routesOnly ? <h3 className="mb-2 font-display text-base font-bold">已登记技术路线</h3> : null}
      {list.isPending || (onlyFavorites && favorites.isPending) ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : (list.isError && !list.data) || (onlyFavorites && favorites.isError) ? null : caps.length === 0 ? (
        <EmptyNote>{onlyFavorites ? "没有符合条件的收藏。点记录上的星标即可收藏。" : skillsOnly ? "没有匹配的已登记 Skill。" : "没有匹配的能力记录。"}</EmptyNote>
      ) : (
        <div className="space-y-3">
          {caps.map((c) => {
            const stat = usageBySlug.get(c.slug);
            const registered = registeredSkillKind(c.kind);
            const route = capabilityCategoryOf(c.kind) === "route";
            const styleHints=c.contracts?.find(contract=>contract.style_hints)?.style_hints;
            const builtInUnit = builtInUnitRef(c);
            const defaultPurpose = registered === "skill-pack" ? "skillPack" : registered ? "skill"
              : c.kind === "knowledge-base" ? "guide" : /^(cli|mcp-server|file-contract)$/.test(c.kind) ? "tool" : "ability";
            const purpose = route ? "route" : purposeFromTopics(c.name, [c.slug], defaultPurpose);
            return (
            <div
              key={c.id}
              className="rounded-lg border p-4"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <ResourcePurpose kind={purpose} />
                <p className="font-display text-lg font-bold">{c.name}</p>
                <span className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>
                  {c.slug}
                  {c.version ? ` · ${c.version}` : ""}
                </span>
                <Badge tone={c.status === "wired" && !c.wired_unverified ? "ok" : "accent"}>
                  {c.kind === builtInSkillKind ? "内置 Skill" : c.kind === builtInResourceKind ? "内置资源" : c.wired_unverified ? "自报接通、未核验" : CAP_STATUS_LABEL[c.status]}
                </Badge>
                {route ? <Badge tone="accent">组合型能力</Badge> : null}
                {registered && defaultPurpose !== purpose
                  ? <Badge tone="accent">{registered === "skill-pack" ? "Skill 包" : "Skill"}</Badge> : null}
                {c.license ? <Badge>{c.license}</Badge> : null}
                <div className="ml-auto"><FavoriteButton item={{ kind: "capability", id: c.id }} title={c.name}
                  active={isFavorite(c)} disabled={!favorites.isSuccess} /></div>
              </div>
              <p className="mt-2 text-sm">{c.description}</p>
              {stat ? <p className="mt-1 text-xs" style={{ color: "var(--dim)" }}>
                执行 {stat.finished} 次 · 失败 {stat.failed} 次 · 用于 {stat.goals} 个小目标
              </p> : null}

              <div className="mt-3 flex flex-wrap gap-2">
                {c.interfaces.map((i) => (
                  <span
                    key={i.face}
                    className="rounded-md border px-2 py-1 text-xs"
                    style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
                    title={builtInUnit?.path ?? i.note}
                  >
                    <strong style={{ color: "var(--accent)" }}>
                      {FACE_LABEL[i.face] ?? i.face}
                    </strong>
                    {i.note ? <span style={{ color: "var(--dim)" }}> · {builtInUnit?.path ?? i.note}</span> : null}
                  </span>
                ))}
              </div>

              <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                <div className="flex gap-2">
                  <dt className="shrink-0" style={{ color: "var(--dim)" }}>输入</dt>
                  <dd>{c.inputs || "—"}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="shrink-0" style={{ color: "var(--dim)" }}>输出</dt>
                  <dd>{c.outputs || "—"}</dd>
                </div>
              </dl>

              {styleHints ? <div className="mt-3 text-sm" aria-label="可能适用的风格类型">
                <p className="font-semibold">可能适用的风格类型 <span className="font-normal text-xs" style={{color:"var(--dim)"}}>仅建议，不绑定</span></p>
                <div className="mt-1 flex flex-wrap gap-1">{styleHints.families.map(family=><Badge key={family}>{family}</Badge>)}</div>
                <div className="mt-2 space-y-1">{styleHints.examples.map(example=><div key={example.name} className="break-words text-xs">
                  <span className="font-semibold">{example.name}</span>{" "}<Badge tone={example.fit==="demonstrated"?"ok":"accent"}>{example.fit==="demonstrated"?"样片实证":"可尝试"}</Badge>
                  <p style={{color:"var(--dim)"}}>{example.note}</p>
                  {(example.resource_ids.length||example.style_refs.length)?<p style={{color:"var(--dim)"}}>资料引用：{[...example.resource_ids,...example.style_refs.map(ref=>ref.system_id+"/"+ref.id)].join("、")}</p>:null}
                </div>)}</div>
              </div> : null}

              {<div className="mt-3 text-sm" aria-label={route?"技术路线功能契约":"功能契约"}>
                <p className="font-semibold">可独立匹配的功能</p>
                {c.contracts?.length ? <div className="mt-1 space-y-2">{c.contracts.map(contract => <details key={contract.id} className="rounded border px-2 py-2" style={{borderColor:"var(--border)"}}>
                  <summary className="cursor-pointer break-words">{contract.gives} <span className="text-xs" style={{color:"var(--dim)"}}>· {contract.dimension==="3d"?"真实三维":contract.dimension==="2d"?"二维":contract.dimension}</span></summary>
                  <div className="mt-2 space-y-1 text-xs break-words">
                    <p style={{color:"var(--dim)"}}>{contract.id} · {contract.effect}</p>
                    <p>输入：{contract.accepts.join("、")||"已内置的指定参考"}</p>
                    <p>输出：{contract.produces.join("、")}</p>
                    <p>适用：{contract.applies_when}</p>
                    <p>边界：{contract.boundary}</p>
                    <p>验收：{contract.check}</p>
                  </div>
                </details>)}</div> : <p style={{color:"var(--dim)"}}>暂无类型契约，不能参与自动寻路。请按实际功能登记版本化契约后再调用。</p>}
              </div>}

              {c.checks.length > 0 ? (
                <div className="mt-3 text-sm">
                  <p style={{ color: "var(--dim)" }}>验收法</p>
                  <ul className="mt-1 list-inside list-disc space-y-0.5">
                    {c.checks.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {c.triggers.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {c.triggers.map((t) => (
                    <Badge key={t}>{t}</Badge>
                  ))}
                </div>
              ) : null}

              <p className="font-mono2 mt-3 text-xs" style={{ color: "var(--dim)" }}>
                {c.slug === "hardlight-news" ? (
                  <a href="/guides/design-assets/hardlight-news/index.html" target="_blank" rel="noreferrer" className="underline">
                    打开双主播动画预览
                  </a>
                ) : null}
                {c.repo_url ? (
                  <a href={c.repo_url} target="_blank" rel="noreferrer" className="underline">
                    {c.repo_url}
                  </a>
                ) : null}
                {c.attribution ? <span> · {c.attribution}</span> : null}
                {c.notes ? <span> · {c.notes}</span> : null}
              </p>

              <div className="mt-3 flex gap-2">
                {!builtInUnit ? <GhostButton onClick={(event) => startEdit(c, event.currentTarget)}>编辑</GhostButton> : null}
                {confirmDelete === c.id ? (
                  <>
                    <GhostButton danger onClick={() => del.mutate(c.id)}>
                      确认删除
                    </GhostButton>
                    <GhostButton onClick={() => setConfirmDelete(null)}>取消</GhostButton>
                  </>
                ) : (
                  <GhostButton danger onClick={() => setConfirmDelete(c.id)}>
                    删除
                  </GhostButton>
                )}
              </div>
            </div>
            );
          })}
        </div>
      )}
      {skillsOnly && active && !onlyFavorites ? <DesignSystemSkills key={query.trim()} query={query.trim().slice(0, 200)} /> : null}
    </div>
  );
}
