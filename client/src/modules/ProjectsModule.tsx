import { ReverseMindMap } from "./projects/ReversePackage";
// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { api, requestFirstDraft } from "../api";
import { findScriptStyle, SCRIPT_STYLE_PRESETS, type ScriptStyleId } from "../../../shared/script-styles";
import { Chip, EmptyNote, Field, fmtDate, GhostButton, PrimaryButton, type Project, RUN_STATUS_LABEL, type RunStatus, RunStatusBadge, type Suggestion, TextArea, TextInput, useInvalidate } from "../app/shared";
import { ColorSchemesSection } from "./ColorSchemes";
import { DesignStackPanel } from "./projects/DesignStackPanel";
import { FilmTypePanel } from "./projects/FilmTypePanel";
import { useMutation, useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

export const ProjectTextEditor = lazy(() => import("../ProjectTextEditor"));
const SCRIPT_STYLE_OPTIONS = [
  { id: "", label: "不指定", description: "" },
  ...SCRIPT_STYLE_PRESETS,
] as const;

export function ProjectDetail({
  projectId,
  onBack,
  onOpenDesign,
  onOpenPlan,
  onReference,
  onSuggest,
}: {
  projectId: number;
  onBack: () => void;
  onOpenDesign: (id: number) => void;
  onOpenPlan: (id: number) => void;
  onReference: (id: number) => void;
  onSuggest: (projectId: number, s: Suggestion) => void;
}) {
  const invalidate = useInvalidate();
  const detail = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => api.getProject({ id: projectId, include_history_body: false }),
  });
  const project = detail.data?.project ?? null;
  const versions = detail.data?.versions ?? [];

  const [panel,setPanel] = useState("项目信息");
  const detailRoot = useRef<HTMLDivElement>(null);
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
  const reverse = project.project_mode === "reverse";
  const scriptStyle = findScriptStyle(project.script_style ?? "");
  const metadata = <>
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
          <Field label={reverse?"分析目标":"创作目标"}>
            <TextInput
              aria-label={reverse?"分析目标":"创作目标"}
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
  </>;

  return (
    <div ref={detailRoot} className="project-desk">
      <div className="project-desk-heading">
        <h2>{reverse && <span className="reverse-prefix">逆向工程 / </span>}{project.name}</h2>
        <div className="flex flex-wrap items-center gap-2">
        <GhostButton onClick={onBack}>← 全部项目</GhostButton>
        {reverse ? <>
          <PrimaryButton onClick={()=>onReference(projectId)}>在工作台逆向</PrimaryButton>
        </> : <PrimaryButton onClick={() => onOpenPlan(projectId)}>去视觉规划 →</PrimaryButton>}
        {!reverse && <><button type="button" className="app-button" aria-haspopup="dialog" onClick={() => onOpenDesign(projectId)}>设计画布</button>
        {detail.data?.runs.latest ? <a className="app-button" href={`?module=overview&run=${detail.data.runs.latest.id}`}>查看 AI 执行进度 →</a> : null}</>}
        </div>
      </div>
      {reverse ? <nav className="project-jumps" aria-label="逆向工程分区">
        {["项目信息","原片文稿"].map(name=>
          <button key={name} type="button" aria-pressed={panel===name} onClick={()=>setPanel(name)}>{name}</button>)}
      </nav> : <nav className="project-jumps" aria-label="项目分区">
        {["文案与版本","项目信息","片型","设计系统","色板","执行单","下一步建议"].map(label =>
          <button key={label} type="button" onClick={() => {
            const section = detailRoot.current?.querySelector<HTMLElement>(`[data-project-section="${label}"]`);
            section?.scrollIntoView({block:"start"});
            section?.focus({preventScroll:true});
          }}>{label}</button>)}
      </nav>}

      <div hidden={reverse && panel!=="原片文稿"}>
      {!reverse && scriptStyle ? (
        <p className="mb-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
          <span className="font-semibold">文稿风格 · {scriptStyle.label}</span>
          <span style={{ color: "var(--dim)" }}>{scriptStyle.description}</span>
        </p>
      ) : null}
      <div data-project-section="文案与版本" tabIndex={-1}>
      <Suspense fallback={<p role="status">正在打开文案编辑…</p>}>
        <ProjectTextEditor reference={reverse} title={reverse?"原片文稿":"文案与版本"} key={`${projectId}:${project.created_at}`} projectId={projectId} projectKey={project.created_at} versions={versions} scriptStyle={scriptStyle?.id ?? ""} />
      </Suspense>
      </div>

      </div>
      <div hidden={reverse && panel!=="项目信息"}>
      <div data-project-section="项目信息" tabIndex={-1}
        className="rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        {reverse && <ReverseMindMap projectId={projectId} active={panel==="项目信息"}/>}
        {reverse ? <details className="mt-4">
          <summary className="cursor-pointer text-sm">编辑项目名称与分析目标</summary>
          <div className="mt-3">{metadata}</div>
        </details> : metadata}
        {!reverse && <>
        <div
          data-project-section="片型" tabIndex={-1} className="mt-4 border-t pt-4"
          style={{ borderColor: "var(--border)" }}
        >
          <FilmTypePanel projectId={projectId} current={project.film_type} />
        </div>
        <div
          data-project-section="设计系统" tabIndex={-1} className="mt-4 border-t pt-4"
          style={{ borderColor: "var(--border)" }}
        >
          <DesignStackPanel projectId={projectId} />
        </div>
        <div
          data-project-section="色板" tabIndex={-1} className="mt-4 border-t pt-4"
          style={{ borderColor: "var(--border)" }}
        >
          <ColorSchemesSection projectId={projectId} />
        </div>
        </>}
        {!reverse && <div
          data-project-section="执行单" tabIndex={-1} className="mt-4 border-t pt-4"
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
              还没有制作任务。可在视觉规划里点「创建制作任务」。
            </p>
          )}
        </div>}
      </div>

      {!reverse && <>
      <h3 data-project-section="下一步建议" tabIndex={-1} className="font-display mt-8 mb-3 text-xl font-bold">下一步建议</h3>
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
      </>}
      </div>
    </div>
  );
}

export function ProjectsModule({
  openId,
  setOpenId,
  headerActions,
  onOpenDesign,
  onOpenPlan,
  onReference,
  onSuggest,
}: {
  openId: number | null;
  setOpenId: (id: number | null) => void;
  headerActions: HTMLDivElement | null;
  onOpenDesign: (id: number) => void;
  onOpenPlan: (id: number) => void;
  onReference: (id: number) => void;
  onSuggest: (projectId: number, s: Suggestion) => void;
}) {
  const invalidate = useInvalidate();
  const list = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  // 展开/收起状态仍然是本组件自己的，不用提升到 App.tsx；只有按钮本身的渲染位置
  // 通过 headerActions 容器挂到顶栏那一行。
  const [showNew, setShowNew] = useState(false);
  const [projectMode,setProjectMode]=useState<"production"|"reverse">("production");
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [script, setScript] = useState("");
  const [scriptStyleId, setScriptStyleId] = useState<ScriptStyleId>("");
  const scriptStyleFieldId = useId();
  const draftRequest = useRef<AbortController | null>(null);
  const [draftPending, setDraftPending] = useState(false);
  const [useDefaultSkill, setUseDefaultSkill] = useState(true);
  const [draftNotice, setDraftNotice] = useState<{ error: boolean; text: string } | null>(null);
  useEffect(() => () => draftRequest.current?.abort(), []);
  function cancelDraft() {
    draftRequest.current?.abort();
    draftRequest.current = null;
    setDraftPending(false);
  }
  async function generateDraft() {
    if (draftRequest.current || script.trim() || !name.trim() || !goal.trim()) return;
    const controller = new AbortController();
    draftRequest.current = controller;
    setDraftPending(true);
    setDraftNotice(null);
    try {
      const result = await requestFirstDraft({ title: name, goal, style: scriptStyleId, use_default: useDefaultSkill }, controller.signal);
      if (controller.signal.aborted) return;
      if (!result.script) {
        setDraftNotice({ error: true, text: result.notice ?? "未能生成初稿，请重试。" });
        return;
      }
      setScript(result.script);
      setDraftNotice({ error: false, text: result.skill_reference
        ? `已用「${result.skill_reference.name}」生成初稿。可以编辑，创建项目时才保存为 v1。`
        : "已生成初稿。可以编辑，创建项目时才保存为 v1。" });
    } catch (error) {
      if (!controller.signal.aborted) setDraftNotice({ error: true, text: error instanceof Error ? error.message : "初稿生成失败" });
    } finally {
      if (draftRequest.current === controller) cancelDraft();
    }
  }
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const create = useMutation({
    mutationFn: (_openDesign: boolean) =>
      api.createProject({ name: name.trim(), goal, script:projectMode==="reverse"?"":script,
        ...(projectMode==="reverse"?{project_mode:"reverse" as const}:{script_style:scriptStyleId}) }),
    onSuccess: async (r, openDesign) => {
      if(projectMode==="reverse") await list.refetch();
      setShowNew(false);
      setProjectMode("production");
      setName("");
      setGoal("");
      setScript("");
      setScriptStyleId("");
      setUseDefaultSkill(true);
      setDraftNotice(null);
      invalidate();
      if(projectMode==="reverse"){onReference(r.id);return;}
      setOpenId(r.id);
      if (openDesign) onOpenDesign(r.id);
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
        onOpenDesign={onOpenDesign}
        onOpenPlan={onOpenPlan}
        onReference={onReference}
        onSuggest={onSuggest}
      />
    );
  }

  const projects: Project[] = list.data?.projects ?? [];
  return (
    <div>
      {/* 视觉上不再重复显示“创作项目”（顶栏子选项本身已经是这个文字），但页面语义
         标题（heading 角色）必须保留——屏幕阅读器和既有测试都依赖它判断当前在哪个
         页面，所以用 sr-only 只隐藏视觉呈现，不去掉语义结构。
         “新建项目”按钮通过 createPortal 挂到顶栏右侧的操作区容器（headerActions，
         来自 App.tsx 里 ModuleNavigation 的 actionsRef），和下面分栏文字横向对齐，
         展开/收起状态仍留在本组件自己管理。 */}
      <h2 className="sr-only">创作项目</h2>
      {headerActions ? createPortal(
        <span className="new-project-action">
          <PrimaryButton onClick={() => { if (showNew) cancelDraft(); setShowNew(!showNew); }}>
            {showNew ? "收起" : "＋ 新建项目"}
          </PrimaryButton>
        </span>,
        headerActions,
      ) : null}

      {showNew ? (
        <form
          method="post"
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
          onSubmit={(event) => {
            event.preventDefault();
            if (!create.isPending && !draftRequest.current) {
              const submitter = (event.nativeEvent as SubmitEvent).submitter;
              create.mutate(submitter?.getAttribute("value") === "design");
            }
          }}
        >
          <fieldset className="mb-3 flex flex-wrap gap-3">
            <legend className="mb-1 text-sm font-semibold">项目入口</legend>
            <label className="flex items-center gap-2"><input name="project_mode" type="radio" checked={projectMode==="production"} onChange={()=>setProjectMode("production")} disabled={draftPending||create.isPending}/>常规制作</label>
            <label className="flex items-center gap-2"><input name="project_mode" type="radio" checked={projectMode==="reverse"} onChange={()=>setProjectMode("reverse")} disabled={draftPending||create.isPending}/>视频逆向工程</label>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="项目名称（必填）">
              <TextInput
                aria-label="新项目名称"
                      disabled={draftPending}
                name="name"
                required
                pattern={".*\\S.*"}
                title="项目名称至少包含一个非空白字符"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label={projectMode==="reverse"?"分析目标":"创作目标"}>
              <TextInput
                aria-label={projectMode==="reverse"?"新项目分析目标":"新项目创作目标"}
                      disabled={draftPending}
                name="goal"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
              />
            </Field>
          </div>
          {projectMode==="production" ? <>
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
                      disabled={draftPending}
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
                      disabled={draftPending}
                name="script"
                rows={6}
                value={script}
                onChange={(e) => setScript(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" className="app-button" onClick={() => draftPending ? cancelDraft() : void generateDraft()}
              disabled={!draftPending && (!name.trim() || !goal.trim() || !!script.trim() || create.isPending)}>
              {draftPending ? "取消生成" : "AI 写初稿"}
            </button>
            <label className="inline-flex items-center gap-2 text-sm" style={{ color: "var(--dim)" }}>
              <input type="checkbox" checked={useDefaultSkill} disabled={draftPending}
                onChange={event => setUseDefaultSkill(event.target.checked)} />
              使用默认改写 Skill
            </label>
          </div>
          {draftPending ? <p role="status" className="text-sm">正在写初稿…</p> : null}
          {draftNotice ? <p role={draftNotice.error ? "alert" : "status"} className="text-sm">{draftNotice.text}</p> : null}
          </> : <p className="mt-3 text-sm">创建后可在工作台导入原片、划分片段并标注分析重点。</p>}
          <div className="mt-3">
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="app-button is-primary" disabled={create.isPending || draftPending}>
                {create.isPending ? "正在创建…" : projectMode==="reverse" ? "创建并进入逆向工程" : "创建项目"}
              </button>
              {projectMode==="production" && <button type="submit" name="destination" value="design" aria-haspopup="dialog" className="app-button" disabled={create.isPending || draftPending}>
                创建并打开设计画布
              </button>}
            </div>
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
                <div className="flex flex-wrap gap-2">
                  {p.project_mode==="reverse" && <PrimaryButton onClick={()=>onReference(p.id)}>在工作台逆向</PrimaryButton>}
                  {p.project_mode==="reverse" ? <GhostButton onClick={()=>setOpenId(p.id)}>项目信息</GhostButton>
                    : <PrimaryButton onClick={() => setOpenId(p.id)}>打开</PrimaryButton>}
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
