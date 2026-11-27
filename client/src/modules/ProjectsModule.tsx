// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { api } from "../api";
import { findScriptStyle, SCRIPT_STYLE_PRESETS, type ScriptStyleId } from "../../../shared/script-styles";
import { Badge, Chip, ColorSwatch, EmptyNote, Field, fmtDate, GhostButton, PrimaryButton, type Project, RUN_STATUS_LABEL, type RunStatus, RunStatusBadge, SectionTitle, type Suggestion, TextArea, TextInput, useInvalidate } from "../app/shared";
import { ColorSchemesSection } from "./ColorSchemes";
import { DesignStackPanel } from "./projects/DesignStackPanel";
import { FilmTypePanel } from "./projects/FilmTypePanel";
import { useMutation, useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useId, useState } from "react";

export const ProjectTextEditor = lazy(() => import("../ProjectTextEditor"));
const SCRIPT_STYLE_OPTIONS = [
  { id: "", label: "不指定", description: "" },
  ...SCRIPT_STYLE_PRESETS,
] as const;

// 设计系统选择器：内置只读索引（158 套），点选即存；官方组置顶带「官方」标记，底座组紧随带「底座」标记
export function DsBadge({ badge }: { badge: string }) {
  if (badge === "official") return <Badge tone="accent">官方</Badge>;
  if (badge === "base") return <Badge tone="ok">底座</Badge>;
  return null;
}

export function DesignSystemPicker({
  projectId,
  currentId,
}: {
  projectId: number;
  currentId: string;
}) {
  const invalidate = useInvalidate();
  const list = useQuery({
    queryKey: ["designSystems"],
    queryFn: () => api.listDesignSystems({ query: "" }),
  });
  const systems = list.data?.systems ?? [];
  const selected = systems.find((s) => s.id === currentId);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const setDs = useMutation({
    mutationFn: async (dsId: string) =>
      await api.setProjectDesignSystem({
        id: projectId,
        design_system_id: dsId,
      }),
    onSuccess: (_r, dsId) => {
      setOpen(false);
      setNote(
        dsId
          ? "已保存：任务包将按路径引用这套设计系统的契约文件"
          : "已清空设计系统选择",
      );
      invalidate();
    },
    onError: (e) => setNote(`保存失败：${String(e)}`),
  });
  const q = query.trim().toLowerCase();
  const filtered = q
    ? systems.filter((s) =>
        [
          s.id,
          s.name,
          s.category,
          s.font,
          s.source,
          s.badge === "official" ? "官方" : s.badge === "base" ? "底座" : "",
        ]
          .join(" ")
          .toLowerCase()
          .includes(q),
      )
    : systems;

  return (
    <div>
      <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
        设计系统
        <span className="ml-2 text-xs">
          设计系统库只读索引（共 158 套：官方 4 套置顶、底座 2 套、OpenDesign 152 套），点选即保存
        </span>
      </span>
      {currentId ? (
        <div className="flex flex-wrap items-center gap-2">
          <ColorSwatch color={selected?.color ?? ""} />
          <span className="font-semibold">
            {selected?.name ?? currentId}
          </span>
          {selected ? <DsBadge badge={selected.badge} /> : null}
          {selected ? (
            <span className="text-sm" style={{ color: "var(--dim)" }}>
              {selected.category}
              {selected.font ? ` · ${selected.font}` : ""}
            </span>
          ) : null}
          <GhostButton
            ariaLabel="清空设计系统选择"
            onClick={() => setDs.mutate("")}
          >
            清空选择
          </GhostButton>
          <GhostButton onClick={() => setOpen(!open)}>
            {open ? "收起列表" : "改选"}
          </GhostButton>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm" style={{ color: "var(--dim)" }}>
            未选择（任务包不带设计系统引用）
          </span>
          <GhostButton onClick={() => setOpen(!open)}>
            {open ? "收起列表" : "选择设计系统"}
          </GhostButton>
        </div>
      )}
      {open ? (
        <div className="mt-3">
          <TextInput
            aria-label="搜索设计系统"
            placeholder="按名称 / 类别 / 字体 / 标记搜索，如 AI、官方、底座、Inter"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>
            {list.isPending
              ? "加载索引中…"
              : `共 ${filtered.length} 套（点选即保存）`}
          </p>
          <div
            className="mt-1 max-h-72 overflow-auto rounded-md border"
            style={{ borderColor: "var(--border)" }}
          >
            {filtered.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-label={`选择设计系统 ${s.name}`}
                disabled={setDs.isPending}
                onClick={() => setDs.mutate(s.id)}
                className="flex w-full items-center gap-2 px-3 py-2 text-left disabled:opacity-40"
                style={{
                  background:
                    s.id === currentId ? "var(--surface2)" : "transparent",
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <ColorSwatch color={s.color} />
                <span className="font-medium">{s.name}</span>
                <DsBadge badge={s.badge} />
                <span className="text-sm" style={{ color: "var(--dim)" }}>
                  {s.category}
                </span>
                {s.font ? (
                  <span
                    className="ml-auto text-sm"
                    style={{ color: "var(--dim)" }}
                  >
                    {s.font}
                  </span>
                ) : null}
              </button>
            ))}
            {!list.isPending && filtered.length === 0 ? (
              <p
                className="px-3 py-4 text-sm"
                style={{ color: "var(--dim)" }}
              >
                没有匹配的设计系统，换个关键词试试。
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
      {note ? (
        <p className="mt-2 text-sm" style={{ color: "var(--accent)" }}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

export function ProjectDetail({
  projectId,
  onBack,
  onOpenPlan,
  onSuggest,
}: {
  projectId: number;
  onBack: () => void;
  onOpenPlan: (id: number) => void;
  onSuggest: (projectId: number, s: Suggestion) => void;
}) {
  const invalidate = useInvalidate();
  const detail = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => api.getProject({ id: projectId, include_history_body: false }),
  });
  const project = detail.data?.project ?? null;
  const versions = detail.data?.versions ?? [];

  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [metaDirty, setMetaDirty] = useState(false);
  useEffect(() => {
    if (project && !metaDirty) {
      setName(project.name);
      setGoal(project.goal);
    }
  }, [project, metaDirty]);

  const [msg, setMsg] = useState("");

  const updateMeta = useMutation({
    mutationFn: async () =>
      await api.updateProject({ id: projectId, name: name.trim(), goal }),
    onSuccess: () => {
      setMetaDirty(false);
      setMsg("项目信息已保存");
      invalidate();
    },
  });
  if (detail.isPending) return <p style={{ color: "var(--dim)" }}>加载中…</p>;
  if (!project) return <EmptyNote>项目不存在或已被删除。</EmptyNote>;
  const suggestions: Suggestion[] = detail.data?.suggestions ?? [];
  const scriptStyle = findScriptStyle(project.script_style ?? "");

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <GhostButton onClick={onBack}>← 全部项目</GhostButton>
        <PrimaryButton onClick={() => onOpenPlan(projectId)}>
          去视觉规划 →
        </PrimaryButton>
        {detail.data?.runs.latest ? <a className="app-button" href={`?module=overview&run=${detail.data.runs.latest.id}`}>查看 AI 执行进度 →</a> : null}
      </div>

      {scriptStyle ? (
        <p className="mb-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
          <span className="font-semibold">文稿风格 · {scriptStyle.label}</span>
          <span style={{ color: "var(--dim)" }}>{scriptStyle.description}</span>
        </p>
      ) : null}
      <Suspense fallback={<p role="status">正在打开文案编辑…</p>}>
        <ProjectTextEditor key={`${projectId}:${project.created_at}`} projectId={projectId} projectKey={project.created_at} versions={versions} scriptStyle={scriptStyle?.id ?? ""} />
      </Suspense>

      <div
        className="rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="项目名称">
            <TextInput
              aria-label="项目名称"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setMetaDirty(true);
              }}
            />
          </Field>
          <Field label="创作目标">
            <TextInput
              aria-label="创作目标"
              value={goal}
              onChange={(e) => {
                setGoal(e.target.value);
                setMetaDirty(true);
              }}
            />
          </Field>
        </div>
        <div className="mt-3">
          <PrimaryButton
            disabled={!name.trim() || updateMeta.isPending}
            onClick={() => updateMeta.mutate()}
          >
            保存项目信息
          </PrimaryButton>
          {msg ? <p role="status" className="mt-2 text-sm">{msg}</p> : null}
        </div>
        <div
          className="mt-4 border-t pt-4"
          style={{ borderColor: "var(--border)" }}
        >
          <FilmTypePanel projectId={projectId} current={project.film_type} />
        </div>
        <div
          className="mt-4 border-t pt-4"
          style={{ borderColor: "var(--border)" }}
        >
          <DesignSystemPicker
            projectId={projectId}
            currentId={project.design_system_id}
          />
          <DesignStackPanel projectId={projectId} />
        </div>
        <div
          className="mt-4 border-t pt-4"
          style={{ borderColor: "var(--border)" }}
        >
          <ColorSchemesSection projectId={projectId} />
        </div>
        <div
          className="mt-4 border-t pt-4"
          style={{ borderColor: "var(--border)" }}
        >
          <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
            执行单（在「视觉规划」生成、在「执行与审片」领取执行）
          </span>
          {detail.data && detail.data.runs.counts.total > 0 ? (
            <div>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(RUN_STATUS_LABEL) as RunStatus[]).map((s) => (
                  <Chip key={s}>
                    {RUN_STATUS_LABEL[s]} {detail.data.runs.counts[s]}
                  </Chip>
                ))}
                <Chip accent>共 {detail.data.runs.counts.total} 张</Chip>
              </div>
              {detail.data.runs.latest ? (
                <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span style={{ color: "var(--dim)" }}>最近一张：</span>
                  <span className="font-semibold">
                    {detail.data.runs.latest.title}
                  </span>
                  <RunStatusBadge status={detail.data.runs.latest.status} />
                  <span style={{ color: "var(--dim)" }}>
                    {fmtDate(detail.data.runs.latest.created_at)}
                  </span>
                  {detail.data.runs.latest.summary ? (
                    <span className="w-full whitespace-pre-wrap" style={{ color: "var(--dim)" }}>
                      {detail.data.runs.latest.summary}
                    </span>
                  ) : null}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              还没有执行单 — 去视觉规划点「生成执行单」。
            </p>
          )}
        </div>
      </div>

      <h3 className="font-display mt-8 mb-3 text-xl font-bold">下一步建议</h3>
      <div
        className="rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <p className="mb-3 text-sm" style={{ color: "var(--dim)" }}>
          按项目当前状态由服务端实时算出（场景 / 执行单 / 评价 / 收据 / 三维配方的缺口），点按钮直达对应模块处理。
        </p>
        {suggestions.length === 0 ? (
          <p className="text-sm" style={{ color: "var(--dim)" }}>
            暂无建议 — 当前状态没有触发任何待办项。
          </p>
        ) : (
          <ul className="space-y-3">
            {suggestions.map((s) => (
              <li
                key={s.key}
                className="flex flex-wrap items-center gap-3 rounded-md border px-3 py-2.5"
                style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
              >
                <div className="min-w-52 flex-1">
                  <p className="font-semibold">{s.text}</p>
                  <p className="mt-0.5 text-sm" style={{ color: "var(--dim)" }}>
                    触发原因：{s.reason}
                  </p>
                </div>
                <PrimaryButton onClick={() => onSuggest(projectId, s)}>
                  去处理 →
                </PrimaryButton>
              </li>
            ))}
          </ul>
        )}
      </div>

    </div>
  );
}

export function ProjectsModule({
  openId,
  setOpenId,
  onOpenPlan,
  onSuggest,
}: {
  openId: number | null;
  setOpenId: (id: number | null) => void;
  onOpenPlan: (id: number) => void;
  onSuggest: (projectId: number, s: Suggestion) => void;
}) {
  const invalidate = useInvalidate();
  const list = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [script, setScript] = useState("");
  const [scriptStyleId, setScriptStyleId] = useState<ScriptStyleId>("");
  const scriptStyleFieldId = useId();
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const create = useMutation({
    mutationFn: async () =>
      await api.createProject({ name: name.trim(), goal, script, script_style: scriptStyleId }),
    onSuccess: (r) => {
      setShowNew(false);
      setName("");
      setGoal("");
      setScript("");
      setScriptStyleId("");
      invalidate();
      setOpenId(r.id);
    },
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteProject({ id }),
    onSuccess: (_r, id) => {
      if (openId === id) setOpenId(null);
      setConfirmDelete(null);
      invalidate();
    },
  });

  if (openId !== null) {
    return (
      <ProjectDetail
        key={openId}
        projectId={openId}
        onBack={() => setOpenId(null)}
        onOpenPlan={onOpenPlan}
        onSuggest={onSuggest}
      />
    );
  }

  const projects: Project[] = list.data?.projects ?? [];
  return (
    <div>
      <SectionTitle
        right={
          <PrimaryButton onClick={() => setShowNew(!showNew)}>
            {showNew ? "收起" : "＋ 新建项目"}
          </PrimaryButton>
        }
      >
        创作项目
      </SectionTitle>

      {showNew ? (
        <form
          method="post"
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
          onSubmit={(event) => {
            event.preventDefault();
            if (!create.isPending) create.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="项目名称（必填）">
              <TextInput
                aria-label="新项目名称"
                name="name"
                required
                pattern={".*\\S.*"}
                title="项目名称至少包含一个非空白字符"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="创作目标">
              <TextInput
                aria-label="新项目创作目标"
                name="goal"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
              />
            </Field>
          </div>
          <fieldset className="mt-3">
            <legend className="mb-1 text-sm" style={{ color: "var(--dim)" }}>文稿风格（可选）</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {SCRIPT_STYLE_OPTIONS.map((style) => {
                const id = `${scriptStyleFieldId}-${style.id || "none"}`;
                const labelId = `${id}-label`;
                const descriptionId = `${id}-description`;
                return (
                  <div key={style.id} className="relative rounded-md border" style={{
                    background: "var(--surface2)",
                    borderColor: scriptStyleId === style.id ? "var(--accent)" : "var(--border)",
                  }}>
                    <input
                      id={id}
                      className="absolute left-3 top-4 accent-[var(--accent)]"
                      type="radio"
                      name="script_style"
                      value={style.id}
                      checked={scriptStyleId === style.id}
                      aria-labelledby={labelId}
                      aria-describedby={style.description ? descriptionId : undefined}
                      onChange={() => setScriptStyleId(style.id)}
                    />
                    <label htmlFor={id} className="flex min-h-12 cursor-pointer flex-col justify-center py-2 pl-9 pr-3">
                      <span id={labelId} className="text-sm font-medium">{style.label}</span>
                      {style.description ? <span id={descriptionId} className="mt-1 text-xs" style={{ color: "var(--dim)" }}>
                        {style.description}
                      </span> : null}
                    </label>
                  </div>
                );
              })}
            </div>
          </fieldset>
          <div className="mt-3">
            <Field label="原文案（将成为 v1）">
              <TextArea
                aria-label="新项目原文案"
                name="script"
                rows={6}
                value={script}
                onChange={(e) => setScript(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-3">
            <button type="submit" className="app-button is-primary" disabled={create.isPending}>
              {create.isPending ? "正在创建…" : "创建项目"}
            </button>
            {create.isError ? <p role="alert" className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
              创建失败：{create.error.message}
            </p> : null}
          </div>
        </form>
      ) : null}

      {list.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : projects.length === 0 ? (
        <EmptyNote>还没有项目。点「新建项目」开始第一个创作。</EmptyNote>
      ) : (
        <div className="space-y-3">
          {projects.map((p) => (
            <div
              key={p.id}
              className="rounded-lg border p-4"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display text-lg font-bold">{p.name}</p>
                  <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
                    {p.goal || "（未写创作目标）"}
                  </p>
                  <p className="font-mono2 mt-2 text-xs" style={{ color: "var(--dim)" }}>
                    {p.version_count} 个版本 · 最新{" "}
                    {p.latest_version_no ? `v${p.latest_version_no}` : "—"} · 更新于{" "}
                    {fmtDate(p.updated_at)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <PrimaryButton onClick={() => setOpenId(p.id)}>打开</PrimaryButton>
                  {confirmDelete === p.id ? (
                    <>
                      <GhostButton danger onClick={() => del.mutate(p.id)}>
                        确认删除
                      </GhostButton>
                      <GhostButton onClick={() => setConfirmDelete(null)}>
                        取消
                      </GhostButton>
                    </>
                  ) : (
                    <GhostButton danger onClick={() => setConfirmDelete(p.id)}>
                      删除
                    </GhostButton>
                  )}
                </div>
              </div>
              {confirmDelete === p.id ? (
                <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
                  将连同全部版本、场景与评价一并删除，不可恢复。
                </p>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
