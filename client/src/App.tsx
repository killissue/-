import { OutputReference } from "./OutputReference";
import { ReviewWorkspace, type StudioTool } from "./review/ReviewWorkspace";
import { OverviewDashboard } from "./OverviewDashboard";
import { SettingsModule } from "./SettingsModule";
import { cachedPreferences, useApplyPreferences } from "./preferences";
import { PRIMARY_MODULES, PRIMARY_NAVIGATION, ModuleNavigation, SETTINGS_SECTIONS, EXECUTION_SECTIONS, SectionNavigation, workspaceLocation, sectionUrl, runIdFromSearch, projectIdFromSearch, type ModuleKey, type SettingsSection, type ExecutionSection } from "./SectionNavigation";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { LciDiagnostics } from "./LciDiagnostics";

const DesignSpace = lazy(() => import("./DesignSpace"));
const ProjectTextEditor = lazy(() => import("./ProjectTextEditor"));
const OpenMotionLibrary = lazy(() => import("./OpenMotionLibrary"));

// ---------- 类型 ----------
type Project = ApiResponse<typeof api, "listProjects">["projects"][number];
type Scene = ApiResponse<typeof api, "listScenes">["scenes"][number];
type Capability = ApiResponse<typeof api, "listCapabilities">["capabilities"][number];
type Review = ApiResponse<typeof api, "listReviews">["reviews"][number];
type Lesson = ApiResponse<typeof api, "listLessons">["lessons"][number];
type Guide = ApiResponse<typeof api, "listGuides">["guides"][number];
type GuideRec = ApiResponse<typeof api, "recommendGuides">["recommendations"][number];
type Recipe3d = ApiResponse<typeof api, "listRecipes3d">["recipes"][number];
type ColorScheme = ApiResponse<typeof api, "listColorSchemes">["schemes"][number];
type Run = ApiResponse<typeof api, "listRuns">["runs"][number];
type RunBatch = Run["batches"][number];
type Annotation = ApiResponse<typeof api, "listAnnotations">["annotations"][number];
type Receipt = ApiResponse<typeof api, "listReceipts">["receipts"][number];
type Comparison = ApiResponse<typeof api, "listComparisons">["comparisons"][number];
type Suggestion = ApiResponse<typeof api, "getProject">["suggestions"][number];
type ComparisonSceneCol = ApiResponse<typeof api, "getComparison">["scenes"][number];
type RunStatus = Run["status"];
type LessonStatus = Lesson["status"];
type CapStatus = Capability["status"];

const MODULES = PRIMARY_MODULES;

const FACE_LABEL: Record<string, string> = {
  skill: "技能",
  mcp: "MCP",
  cli: "CLI",
  file: "文件",
};
const FACES = ["skill", "mcp", "cli", "file"] as const;

const CAP_STATUS_LABEL: Record<CapStatus, string> = {
  "registered-manual": "仅登记·手动调用",
  wired: "已接通",
};

const LESSON_STATUS_LABEL: Record<LessonStatus, string> = {
  candidate: "候选",
  verified: "已验证",
  failed: "失败",
};

const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  pending: "待领取",
  claimed: "已领取",
  running: "执行中",
  done: "已完成",
  failed: "失败",
};

const RUN_STATUS_COLOR: Record<RunStatus, string> = {
  pending: "var(--dim)",
  claimed: "var(--warning)",
  running: "var(--info)",
  done: "var(--ok)",
  failed: "var(--danger)",
};

function RunStatusBadge({ status }: { status: RunStatus }) {
  const color = RUN_STATUS_COLOR[status];
  return (
    <span
      className="inline-block rounded-full border px-2 py-0.5 text-xs font-semibold"
      style={{ borderColor: color, color }}
    >
      {RUN_STATUS_LABEL[status]}
    </span>
  );
}

const ANNOTATION_KIND_LABEL: Record<Annotation["kind"], string> = {
  problem: "问题",
  change: "修改",
  keep: "保留",
};

const ANNOTATION_STATUS_LABEL: Record<Annotation["status"], string> = {
  open: "待处理",
  addressed: "已重渲 · 待确认",
  resolved: "已确认解决",
};

const RECEIPT_BY_LABEL: Record<Receipt["executed_by"], string> = {
  ai: "AI 执行",
  human: "人工执行",
  tool: "其他工具",
};

const RECEIPT_VERIFIED_LABEL: Record<Receipt["verified"], string> = {
  passed: "✓ 验证通过",
  failed: "✗ 验证未通过",
  unverified: "未验证",
};

// ---------- 小工具 ----------
function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("zh-CN", { hour12: false });
}

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// ---------- 共享 UI ----------
function Badge({
  children,
  tone = "dim",
}: {
  children: ReactNode;
  tone?: "dim" | "accent" | "danger" | "ok";
}) {
  const color =
    tone === "accent"
      ? "var(--accent)"
      : tone === "danger"
        ? "var(--danger)"
        : tone === "ok"
          ? "var(--ok)"
          : "var(--dim)";
  return (
    <span
      className="inline-block rounded-full border px-2 py-0.5 text-xs"
      style={{ borderColor: color, color }}
    >
      {children}
    </span>
  );
}

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
        {label}
        {hint ? <span className="ml-2 text-xs">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

const inputCls =
  "w-full rounded-md border px-3 py-2 text-base";
const inputStyle = {
  background: "var(--surface2)",
  borderColor: "var(--border)",
  color: "var(--text)",
} as const;

function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={inputCls} style={inputStyle} />;
}
function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={inputCls} style={inputStyle} />;
}
function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={inputCls} style={inputStyle} />;
}

function PrimaryButton({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-40"
      style={{ background: "var(--accent)", color: "#1a1408" }}
    >
      {children}
    </button>
  );
}

function GhostButton({
  children,
  onClick,
  danger,
  ariaLabel,
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      disabled={disabled}
      className="rounded-md border px-3 py-1.5 text-sm disabled:opacity-40"
      style={{
        borderColor: "var(--border)",
        color: danger ? "var(--danger)" : "var(--text)",
        background: "transparent",
      }}
    >
      {children}
    </button>
  );
}

function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-display text-2xl font-bold">{children}</h2>
      {right}
    </div>
  );
}

function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <p
      className="rounded-md border border-dashed px-4 py-6 text-center text-sm"
      style={{ borderColor: "var(--border)", color: "var(--dim)" }}
    >
      {children}
    </p>
  );
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries();
  };
}

function ColorSwatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="inline-block h-4 w-4 shrink-0 rounded-sm border"
      style={{
        background: color || "transparent",
        borderColor: "var(--border)",
      }}
    />
  );
}

// 设计系统选择器：内置只读索引（158 套），点选即存；官方组置顶带「官方」标记，底座组紧随带「底座」标记
function DsBadge({ badge }: { badge: string }) {
  if (badge === "official") return <Badge tone="accent">官方</Badge>;
  if (badge === "base") return <Badge tone="ok">底座</Badge>;
  return null;
}
function DesignSystemPicker({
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

// ---------- 模块 1：创作项目与版本 ----------

function ProjectDetail({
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

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <GhostButton onClick={onBack}>← 全部项目</GhostButton>
        <PrimaryButton onClick={() => onOpenPlan(projectId)}>
          去视觉规划 →
        </PrimaryButton>
        {detail.data?.runs.latest ? <a className="app-button" href={`?module=overview&run=${detail.data.runs.latest.id}`}>查看 AI 执行进度 →</a> : null}
      </div>

      <Suspense fallback={<p role="status">正在打开文案编辑…</p>}>
        <ProjectTextEditor key={`${projectId}:${project.created_at}`} projectId={projectId} projectKey={project.created_at} versions={versions} />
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
          <DesignSystemPicker
            projectId={projectId}
            currentId={project.design_system_id}
          />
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

function ProjectsModule({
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
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const create = useMutation({
    mutationFn: async () =>
      await api.createProject({ name: name.trim(), goal, script }),
    onSuccess: (r) => {
      setShowNew(false);
      setName("");
      setGoal("");
      setScript("");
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
        <div
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="项目名称（必填）">
              <TextInput
                aria-label="新项目名称"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="创作目标">
              <TextInput
                aria-label="新项目创作目标"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-3">
            <Field label="原文案（将成为 v1）">
              <TextArea
                aria-label="新项目原文案"
                rows={6}
                value={script}
                onChange={(e) => setScript(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-3">
            <PrimaryButton
              disabled={!name.trim() || create.isPending}
              onClick={() => create.mutate()}
            >
              创建项目
            </PrimaryButton>
          </div>
        </div>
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

// ---------- 模块 2：视觉规划与任务包（MotionHarness mograph 模型） ----------

type SceneTextKey = "intent" | "style" | "camera" | "motion" | "material" | "sound" | "keep" | "avoid";

const SCENE_FIELDS: { key: SceneTextKey; label: string; rows: number }[] = [
  { key: "intent", label: "表达意图（why）", rows: 2 },
  { key: "style", label: "视觉风格", rows: 2 },
  { key: "camera", label: "运镜", rows: 2 },
  { key: "motion", label: "运动", rows: 2 },
  { key: "material", label: "材质", rows: 2 },
  { key: "sound", label: "声音说明", rows: 2 },
  { key: "keep", label: "保留约束（constraints.keep）", rows: 2 },
  { key: "avoid", label: "避免事项（constraints.avoid）", rows: 2 },
];

type Layer = Scene["layers"][number];
type Cue = Scene["cues"][number];

type LayerForm = {
  id: string;
  type: Layer["type"];
  content: string;
  x: string;
  y: string;
  inPreset: string;
  inAt: string;
  inDur: string;
  outPreset: string;
  outAt: string;
  outDur: string;
  staggerBy: "" | "word" | "char" | "line" | "item";
  staggerEach: string;
  staggerFrom: "start" | "end" | "center";
  unitCount: string;
  springOn: boolean;
  springDamping: string;
  springStiffness: string;
  springMass: string;
  fmtOv: Record<string, { inAt: string; inDur: string; outAt: string }>;
};

type MarkForm = { name: string; frame: string; note: string; prompt: string; skillId: string };
type CueForm = {
  id: string;
  kind: Cue["kind"];
  file: string;
  at: string;
  gain: string;
  fadeOut: string;
};

type SceneFormState = {
  title: string;
  slug: string;
  durFrames: string;
  intent: string;
  style: string;
  camera: string;
  motion: string;
  material: string;
  sound: string;
  keep: string;
  avoid: string;
  layers: LayerForm[];
  marks: MarkForm[];
  cues: CueForm[];
  guideIds: string[];
};

const emptySceneForm: SceneFormState = {
  title: "",
  slug: "",
  durFrames: "90",
  intent: "",
  style: "",
  camera: "",
  motion: "",
  material: "",
  sound: "",
  keep: "",
  avoid: "",
  layers: [],
  marks: [],
  cues: [],
  guideIds: [],
};

const LAYER_TYPE_LABEL: Record<Layer["type"], string> = {
  text: "文字",
  shape: "图形",
  image: "画面",
  other: "其他",
};

const IN_PRESETS = ["cut", "fade", "rise", "drop", "pop", "slide", "wipe", "grow", "blur", "typewriter", "mask", "flip", "track", "scramble", "fall", "line-wipe"];
const OUT_PRESETS = ["fade", "sink", "lift", "shrink", "slide", "wipe", "blur", "cut"];

const emptyLayerForm: LayerForm = {
  id: "",
  type: "text",
  content: "",
  x: "0.5",
  y: "0.5",
  inPreset: "fade",
  inAt: "0",
  inDur: "12",
  outPreset: "",
  outAt: "",
  outDur: "8",
  staggerBy: "",
  staggerEach: "3",
  staggerFrom: "start",
  unitCount: "",
  springOn: false,
  springDamping: "14",
  springStiffness: "120",
  springMass: "1",
  fmtOv: {},
};

function layerToForm(l: Layer): LayerForm {
  return {
    id: l.id,
    type: l.type,
    content: l.content,
    x: String(l.at.x),
    y: String(l.at.y),
    inPreset: l.in?.preset ?? "",
    inAt: l.in ? String(l.in.at) : "0",
    inDur: l.in ? String(l.in.dur) : "12",
    outPreset: l.out?.preset ?? "",
    outAt: l.out ? String(l.out.at) : "",
    outDur: l.out ? String(l.out.dur) : "8",
    staggerBy: l.in?.stagger?.by ?? "",
    staggerEach: l.in?.stagger ? String(l.in.stagger.each) : "3",
    staggerFrom: l.in?.stagger?.from ?? "start",
    unitCount: l.in?.unitCount != null ? String(l.in.unitCount) : "",
    springOn: !!l.in?.spring,
    springDamping: l.in?.spring ? String(l.in.spring.damping) : "14",
    springStiffness: l.in?.spring ? String(l.in.spring.stiffness) : "120",
    springMass: l.in?.spring ? String(l.in.spring.mass) : "1",
    fmtOv: Object.fromEntries(
      Object.entries(l.formats).map(([f, ov]) => [
        f,
        {
          inAt: ov.inAt != null ? String(ov.inAt) : "",
          inDur: ov.inDur != null ? String(ov.inDur) : "",
          outAt: ov.outAt != null ? String(ov.outAt) : "",
        },
      ]),
    ),
  };
}

function clamp01(v: number): number {
  return Number.isNaN(v) ? 0.5 : Math.min(1, Math.max(0, v));
}
function intOr(v: string, fallback: number): number {
  const n = Number.parseInt(v, 10);
  return Number.isNaN(n) ? fallback : n;
}
function numOr(v: string, fallback: number): number {
  const n = Number.parseFloat(v);
  return Number.isNaN(n) ? fallback : n;
}
function posOr(v: string, fallback: number): number {
  const n = numOr(v, fallback);
  return n > 0 ? n : fallback;
}

// 图层表单的分格式覆盖 → 数据（全空的格式不写入；未写字段继承基础值）
function formToFormats(l: LayerForm): Record<string, { inAt?: number; inDur?: number; outAt?: number }> {
  const out: Record<string, { inAt?: number; inDur?: number; outAt?: number }> = {};
  for (const [f, ov] of Object.entries(l.fmtOv)) {
    const o: { inAt?: number; inDur?: number; outAt?: number } = {};
    if (ov.inAt.trim() !== "") o.inAt = intOr(ov.inAt, 0);
    if (ov.inDur.trim() !== "") o.inDur = Math.max(0, intOr(ov.inDur, 0));
    if (ov.outAt.trim() !== "") o.outAt = intOr(ov.outAt, 0);
    if (Object.keys(o).length > 0) out[f] = o;
  }
  return out;
}

// 自动编号：base-序号，避开已用名（图层 / 标记 / cue 一键落条用，零必填）
function nextName(base: string, used: Set<string>): string {
  let n = 1;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

// 图层「高级时序」折叠头的状态徽标：区内有非默认已填值时摘要显示，不把已填数据藏得无声无息
function layerAdvBadges(l: LayerForm, formats: string[]): string[] {
  const out: string[] = [];
  if (l.springOn) out.push("弹簧");
  if (l.staggerBy) out.push("stagger");
  for (const f of formats) {
    const ov = l.fmtOv[f];
    if (ov && (ov.inAt.trim() !== "" || ov.inDur.trim() !== "" || ov.outAt.trim() !== "")) {
      out.push(`${f}覆盖`);
    }
  }
  if (l.unitCount.trim() !== "") out.push("单元数覆盖");
  return out;
}

// 渐进折叠区：默认收起；折叠头带状态徽标（badges 非空时逐个显示，空时显示「未设置」）
function AdvancedFold({
  label,
  badges,
  open,
  onToggle,
  children,
}: {
  label: string;
  badges: string[];
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="mt-3 rounded-md border"
      style={{ borderColor: "var(--border)", background: "var(--surface)" }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={
          badges.length > 0 ? `${label}（已设置：${badges.join("、")}）` : label
        }
        onClick={onToggle}
        className="flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left"
      >
        <span className="text-sm font-semibold">
          {open ? "▾" : "▸"} {label}
        </span>
        {badges.map((b) => (
          <span
            key={b}
            className="rounded-full border px-2 py-0.5 text-xs font-semibold"
            style={{ borderColor: "var(--accent-dim)", color: "var(--accent)" }}
          >
            {b}
          </span>
        ))}
        {badges.length === 0 ? (
          <span className="text-xs" style={{ color: "var(--dim)" }}>
            未设置
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          className="border-t px-3 py-3"
          style={{ borderColor: "var(--border)" }}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

// 图层派生的时刻名（与服务端同一约定）：<layer>In / <layer>Settled / 有出场时 <layer>Out
function layerFormMoments(l: LayerForm): string[] {
  const id = l.id.trim();
  if (!id) return [];
  const names = [`${id}In`, `${id}Settled`];
  if (l.outPreset) names.push(`${id}Out`);
  return names;
}

function Chip({ children, accent }: { children: ReactNode; accent?: boolean }) {
  return (
    <span
      className="font-mono2 inline-block rounded border px-1.5 py-0.5 text-xs"
      style={{
        borderColor: accent ? "var(--accent-dim)" : "var(--border)",
        color: accent ? "var(--accent)" : "var(--dim)",
        background: "var(--surface2)",
      }}
    >
      {children}
    </span>
  );
}

// 参考资料挂载区（场景表单内）：项目可引用指南和人物规范。
// 搜索点选挂载 / 可移除；「按本场景推荐」是关键词重叠匹配，界面如实标注口径
function GuideAttach({
  guideIds,
  onChange,
  sceneText,
}: {
  guideIds: string[];
  onChange: (ids: string[]) => void;
  sceneText: string;
}) {
  const list = useQuery({
    queryKey: ["guides"],
    queryFn: () => api.listGuides({ query: "" }),
  });
  const all: Guide[] = list.data?.guides ?? [];
  const total = list.data?.total ?? 0;
  const byId = new Map(all.map((g) => [g.id, g]));
  const [query, setQuery] = useState("");
  const [recs, setRecs] = useState<GuideRec[]>([]);
  const [recMsg, setRecMsg] = useState("");

  const rec = useMutation({
    mutationFn: async () =>
      await api.recommendGuides({ text: sceneText, exclude_ids: guideIds }),
    onSuccess: (r) => {
      setRecs(r.recommendations);
      setRecMsg(
        r.recommendations.length === 0
          ? "没有与本场景文本关键词重叠的指南，可用上方搜索手动挂载。"
          : "",
      );
    },
    onError: (e) => setRecMsg(`推荐失败：${String(e)}`),
  });

  const attach = (id: string) => {
    if (!guideIds.includes(id)) onChange([...guideIds, id]);
    setRecs((rs) => rs.filter((r) => r.id !== id));
  };
  const detach = (id: string) => onChange(guideIds.filter((g) => g !== id));

  const q = query.trim().toLowerCase();
  const results = q
    ? all
        .filter(
          (g) =>
            !guideIds.includes(g.id) &&
            [g.id, g.category, g.title, g.summary]
              .join(" ")
              .toLowerCase()
              .includes(q),
        )
        .slice(0, 12)
    : [];

  const guideRow = (g: Guide, extra?: ReactNode) => (
    <div
      key={g.id}
      className="flex w-full flex-wrap items-center gap-2 px-3 py-2"
      style={{ borderBottom: "1px solid var(--border)" }}
    >
      <span className="font-medium">{g.title}</span>
      <Badge>{g.category}</Badge>
      <span
        className="font-mono2 min-w-0 flex-1 truncate text-xs"
        style={{ color: "var(--dim)" }}
        title={g.summary}
      >
        guides/{g.id}.md
      </span>
      {extra}
    </div>
  );

  return (
    <div className="mt-5">
      <p className="text-sm font-semibold">
        参考指南
        <span
          className="ml-2 text-xs font-normal"
          style={{ color: "var(--dim)" }}
        >
          指南和本地设计资料{total ? `（共 ${total} 条）` : ""}。挂载后随本场进入任务包。
        </span>
      </p>

      {guideIds.length > 0 ? (
        <ul className="mt-2 space-y-1.5">
          {guideIds.map((id) => {
            const g = byId.get(id);
            return (
              <li key={id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{g?.title ?? id}</span>
                {g ? <Badge>{g.category}</Badge> : null}
                <span
                  className="font-mono2 text-xs"
                  style={{ color: "var(--dim)" }}
                >
                  guides/{id}.md
                </span>
                <GhostButton
                  ariaLabel={`移除指南 ${g?.title ?? id}`}
                  onClick={() => detach(id)}
                >
                  移除
                </GhostButton>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
          尚未挂载参考指南 — 搜索添加，或按本场景文本自动推荐。
        </p>
      )}

      <div className="mt-3">
        <TextInput
          aria-label="搜索指南库"
          placeholder="按标题 / 摘要 / 分类 / id 搜索，如 animation、scroll、css"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {q ? (
          <div
            className="mt-1 max-h-64 overflow-auto rounded-md border"
            style={{ borderColor: "var(--border)" }}
          >
            {results.map((g) =>
              guideRow(
                g,
                <GhostButton
                  ariaLabel={`挂载指南 ${g.title}`}
                  onClick={() => attach(g.id)}
                >
                  挂载
                </GhostButton>,
              ),
            )}
            {!list.isPending && results.length === 0 ? (
              <p
                className="px-3 py-3 text-sm"
                style={{ color: "var(--dim)" }}
              >
                没有未挂载的匹配指南，换个关键词试试。
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <GhostButton
          ariaLabel="按本场景推荐指南"
          onClick={() => {
            if (!rec.isPending) rec.mutate();
          }}
        >
          {rec.isPending ? "匹配中…" : "按本场景推荐"}
        </GhostButton>
        <span className="text-xs" style={{ color: "var(--dim)" }}>
          按关键词匹配推荐：拿本场景的意图、约束与图层内容，与指南标题 /
          摘要做词重叠计分，取前 8 篇 — 是关键词匹配，不是语义理解
        </span>
      </div>
      {recMsg ? (
        <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
          {recMsg}
        </p>
      ) : null}
      {recs.length > 0 ? (
        <div
          className="mt-2 max-h-72 overflow-auto rounded-md border"
          style={{ borderColor: "var(--border)" }}
        >
          {recs.map((g) =>
            guideRow(
              g,
              <>
                <span className="text-xs" style={{ color: "var(--dim)" }}>
                  命中：{g.matched.join("、") || "—"}
                </span>
                <GhostButton
                  ariaLabel={`挂载推荐指南 ${g.title}`}
                  onClick={() => attach(g.id)}
                >
                  挂载
                </GhostButton>
              </>,
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

// 配色方案区（与设计系统选择同区）：执行侧以 Material Color Utilities 生成明暗两套方案后粘贴 JSON 导入；
// 服务端校验 seed 为 #RRGGBB、明暗各含 8 个核心角色且均为合法 hex，缺失/非法逐项点名。卡片显示种子色块与明暗角色色块清单，可删除。
const COLOR_CORE_ROLES = [
  "primary",
  "onPrimary",
  "primaryContainer",
  "secondary",
  "tertiary",
  "error",
  "surface",
  "outline",
] as const;

function RoleSwatchList({ title, roles }: { title: string; roles: Record<string, string> }) {
  const entries = Object.entries(roles);
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold" style={{ color: "var(--dim)" }}>
        {title}（{entries.length} 个角色）
      </p>
      <div className="flex flex-wrap gap-1.5">
        {entries.map(([role, hex]) => (
          <span
            key={role}
            className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
            style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
            title={`${role}: ${hex}`}
          >
            <ColorSwatch color={hex} />
            <span className="font-mono2">{role}</span>
            <span className="font-mono2" style={{ color: "var(--dim)" }}>{hex}</span>
          </span>
        ))}
        {entries.length === 0 ? (
          <span className="text-xs" style={{ color: "var(--dim)" }}>无角色</span>
        ) : null}
      </div>
    </div>
  );
}

function ColorSchemeCard({ s }: { s: ColorScheme }) {
  const invalidate = useInvalidate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [err, setErr] = useState("");
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteColorScheme({ id }),
    onSuccess: () => invalidate(),
    onError: (e) => setErr(String(e)),
  });
  return (
    <div
      className="rounded-lg border p-4"
      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          <span
            aria-hidden
            className="inline-block h-7 w-7 shrink-0 rounded-md border"
            style={{ background: s.seed, borderColor: "var(--border)" }}
          />
          <span className="font-mono2">{s.seed}</span>
          {s.variant ? <Badge tone="accent">{s.variant}</Badge> : null}
          <span className="font-mono2 text-xs font-normal" style={{ color: "var(--dim)" }}>
            #{s.id}
          </span>
          <span className="text-xs font-normal" style={{ color: "var(--dim)" }}>
            {fmtDate(s.created_at)}
          </span>
        </p>
        {confirmDelete ? (
          <GhostButton danger onClick={() => del.mutate(s.id)}>
            确认删除？
          </GhostButton>
        ) : (
          <GhostButton danger onClick={() => setConfirmDelete(true)}>
            删除
          </GhostButton>
        )}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <RoleSwatchList title="浅色 light" roles={s.light} />
        <RoleSwatchList title="深色 dark" roles={s.dark} />
      </div>
      {err ? (
        <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
      ) : null}
    </div>
  );
}

function ColorSchemesSection({ projectId }: { projectId: number }) {
  const invalidate = useInvalidate();
  const list = useQuery({
    queryKey: ["colorSchemes", projectId],
    queryFn: () => api.listColorSchemes({ project_id: projectId }),
  });
  const schemes: ColorScheme[] = list.data?.schemes ?? [];
  const [open, setOpen] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [err, setErr] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const imp = useMutation({
    mutationFn: async () =>
      await api.importColorScheme({
        project_id: projectId,
        scheme_json: jsonText,
      }),
    onSuccess: (r) => {
      setErr("");
      setOkMsg(`已导入配色方案 #${r.id}（种子 ${r.seed}${r.variant ? ` · ${r.variant}` : ""}），任务包 design.colorSchemes 将带入它。`);
      setJsonText("");
      setOpen(false);
      invalidate();
    },
    onError: (e) => {
      setOkMsg("");
      setErr(String(e));
    },
  });
  return (
    <div id="plan-colorschemes">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="block text-sm" style={{ color: "var(--dim)" }}>
          配色方案
          <span className="ml-2 text-xs">
            导入外部生成的明暗配色 JSON。保存的方案会带入新任务包。
          </span>
        </span>
        <GhostButton
          onClick={() => {
            setOpen(!open);
            setErr("");
            setOkMsg("");
          }}
        >
          {open ? "收起导入" : "＋ 导入配色方案"}
        </GhostButton>
      </div>
      {schemes.length === 0 && list.isSuccess && !open ? (
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          还没有配色方案（任务包 design 段不带 colorSchemes）。
        </p>
      ) : null}
      <div className="space-y-3">
        {schemes.map((s) => (
          <ColorSchemeCard key={s.id} s={s} />
        ))}
      </div>
      {open ? (
        <div
          className="mt-3 rounded-md border p-3"
          style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
        >
          <Field
            label="配色方案 JSON"
            hint={`格式 {seed, variant?, light, dark}；seed 须为 #RRGGBB，light 与 dark 必须各含 8 个核心角色（${COLOR_CORE_ROLES.join("、")}）且均为合法 hex，额外角色保留；缺失 / 非法会被逐项点名拒绝`}
          >
            <TextArea
              aria-label="配色方案 JSON"
              rows={9}
              className="font-mono2 w-full rounded-md border px-3 py-2 text-sm"
              placeholder={'{\n  "seed": "#6750A4",\n  "variant": "tonal-spot",\n  "light": { "primary": "#65558F", "onPrimary": "#FFFFFF", "primaryContainer": "#E9DDFF", "secondary": "#625B71", "tertiary": "#7E5260", "error": "#BA1A1A", "surface": "#FDF7FF", "outline": "#7A757F" },\n  "dark": { "primary": "#CFBDFE", "onPrimary": "#36275D", "primaryContainer": "#4D3D75", "secondary": "#CBC2DB", "tertiary": "#EFB8C8", "error": "#FFB4AB", "surface": "#141218", "outline": "#948F99" }\n}'}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
            />
          </Field>
          {err ? (
            <p className="mt-2 whitespace-pre-wrap text-sm" style={{ color: "var(--danger)" }}>
              {err}
            </p>
          ) : null}
          <div className="mt-3 flex gap-2">
            <PrimaryButton
              disabled={!jsonText.trim() || imp.isPending}
              onClick={() => imp.mutate()}
            >
              导入方案
            </PrimaryButton>
            <GhostButton onClick={() => setOpen(false)}>取消</GhostButton>
          </div>
        </div>
      ) : null}
      {okMsg ? (
        <p className="mt-2 text-sm" style={{ color: "var(--ok)" }}>{okMsg}</p>
      ) : null}
    </div>
  );
}

// 三维配方（67js.scene）已验证模板：67js 官方文档原例（box 几何 + 蓝材质 + group/mesh 两节点），本机 MCP 实测 scene_create 成功
const RECIPE3D_TEMPLATE = JSON.stringify(
  {
    format: "67js.scene",
    schemaVersion: 1,
    geometries: [{ id: "cube", type: "box", bevel: 0 }],
    materials: [{ id: "blue", color: [0.1, 0.3, 0.8] }],
    nodes: [
      { id: "group", label: "Assembly" },
      { id: "mesh", parent: "group", geometry: "cube", material: "blue" },
    ],
  },
  null,
  2,
);

// 单张三维配方卡：计数与校验状态、全文查看/复制、关联的执行记录（收据）、导入执行证据
function Recipe3dCard({
  r,
  receipts,
  onEdit,
}: {
  r: Recipe3d;
  receipts: Receipt[];
  onEdit: (r: Recipe3d) => void;
}) {
  const invalidate = useInvalidate();
  const [copied, setCopied] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [err, setErr] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [evidenceText, setEvidenceText] = useState("");
  const [evidenceHash, setEvidenceHash] = useState("");
  const [importErr, setImportErr] = useState("");
  const [importOk, setImportOk] = useState(false);
  const [importDrift, setImportDrift] = useState(false);

  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteRecipe3d({ id }),
    onSuccess: () => invalidate(),
    onError: (e) => setErr(String(e)),
  });
  const importEvidence = useMutation({
    mutationFn: async () =>
      await api.importRecipeEvidence({
        recipe_id: r.id,
        evidence_json: evidenceText,
        ...(evidenceHash.trim() ? { recipe_hash: evidenceHash.trim() } : {}),
      }),
    onSuccess: (res) => {
      setImportErr("");
      setImportOk(true);
      setImportDrift(res.drift);
      setEvidenceText("");
      setEvidenceHash("");
      invalidate();
    },
    onError: (e) => {
      setImportOk(false);
      setImportErr(String(e));
    },
  });

  return (
    <div
      className="rounded-lg border p-4"
      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-display text-lg font-bold">
          {r.title}
          <span className="font-mono2 ml-3 text-xs font-normal" style={{ color: "var(--dim)" }}>
            #{r.id}
          </span>
        </p>
        <div className="flex gap-2">
          <GhostButton
            onClick={async () => {
              const ok = await copyText(JSON.stringify(r.recipe, null, 2));
              setCopied(ok);
            }}
          >
            {copied ? "已复制 ✓" : "复制 JSON"}
          </GhostButton>
          <GhostButton onClick={() => setShowJson(!showJson)}>
            {showJson ? "收起 JSON" : "查看 JSON"}
          </GhostButton>
          <GhostButton onClick={() => onEdit(r)}>编辑</GhostButton>
          {confirmDelete ? (
            <GhostButton danger onClick={() => del.mutate(r.id)}>
              确认删除？
            </GhostButton>
          ) : (
            <GhostButton danger onClick={() => setConfirmDelete(true)}>
              删除
            </GhostButton>
          )}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {r.valid ? (
          <Badge tone="ok">✓ 校验通过</Badge>
        ) : (
          <Badge tone="danger">校验未通过</Badge>
        )}
        <Chip>几何 {r.counts.geometries}</Chip>
        <Chip>材质 {r.counts.materials}</Chip>
        <Chip>节点 {r.counts.nodes}</Chip>
        <Chip>format 67js.scene</Chip>
        <Chip>哈希 {r.content_hash.slice(0, 8)}</Chip>
        <Chip accent>执行记录 {receipts.length} 条</Chip>
        <span className="text-xs" style={{ color: "var(--dim)" }}>
          更新于 {fmtDate(r.updated_at)}
        </span>
      </div>
      {r.warnings.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm" style={{ color: "var(--accent)" }}>
          {r.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      ) : null}
      {r.errors.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm" style={{ color: "var(--danger)" }}>
          {r.errors.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      ) : null}
      {err ? (
        <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
      ) : null}
      {showJson ? (
        <pre
          className="font-mono2 mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border p-3 text-xs"
          style={{ background: "var(--surface2)", borderColor: "var(--border)" }}
        >
          {JSON.stringify(r.recipe, null, 2)}
        </pre>
      ) : null}

      {/* 执行记录：关联到本配方的时刻验证收据 */}
      <div className="mt-4 border-t pt-3" style={{ borderColor: "var(--border)" }}>
        <p className="text-sm font-semibold">执行记录</p>
        {receipts.length === 0 ? (
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
            还没有关联到这条配方的执行记录。用下方「导入执行证据」把一次真实执行的产物回填进来，或在「执行与审片」模块登记收据时关联本配方。
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {receipts.map((rc) => (
              <li key={rc.id} className="flex flex-wrap items-baseline gap-2 text-sm">
                <Badge
                  tone={
                    rc.verified === "passed"
                      ? "ok"
                      : rc.verified === "failed"
                        ? "danger"
                        : "dim"
                  }
                >
                  {RECEIPT_VERIFIED_LABEL[rc.verified]}
                </Badge>
                {rc.drift ? <Badge tone="danger">漂移 · 证据基于旧版配方</Badge> : null}
                <span>{rc.executor_text || RECEIPT_BY_LABEL[rc.executed_by]}</span>
                <span className="text-xs" style={{ color: "var(--dim)" }}>
                  {fmtDate(rc.created_at)}
                </span>
                {rc.tool_chain ? (
                  <span className="font-mono2 min-w-0 text-xs" style={{ color: "var(--dim)" }}>
                    工具链：{rc.tool_chain}
                  </span>
                ) : null}
                {rc.note ? <span className="min-w-0">{rc.note}</span> : null}
                {rc.outputs.length > 0 ? (
                  <span className="font-mono2 w-full text-xs" style={{ color: "var(--dim)" }}>
                    产物：{rc.outputs.map((o) => `${o.label} → ${o.ref}`).join("；")}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {/* 导入执行证据：粘贴 {executor, toolChain, outputs, verified, note}，服务端逐项校验后生成关联收据 */}
        <div className="mt-3">
          {importOpen ? (
            <div
              className="rounded-md border p-3"
              style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
            >
              <Field
                label="执行证据 JSON"
                hint='格式：{ "executor": "…", "toolChain": "…", "outputs": [{ "label": "…", "ref": "…" }], "verified": true, "note": "…" }——executor 与 toolChain 必填非空、outputs 至少 1 条且 label/ref 齐全、verified 必须为布尔值，缺哪项服务端会点名拒绝'
              >
                <TextArea
                  aria-label={`配方${r.id}执行证据 JSON`}
                  rows={7}
                  className="font-mono2 w-full rounded-md border px-3 py-2 text-sm"
                  placeholder={'{\n  "executor": "Codex（本地执行）",\n  "toolChain": "scene_create → scene_review → scene_render_submit",\n  "outputs": [{ "label": "审核网格图", "ref": "viz3d-run/e2e/review.png" }],\n  "verified": true,\n  "note": "三视图与标签正确"\n}'}
                  value={evidenceText}
                  onChange={(e) => setEvidenceText(e.target.value)}
                />
              </Field>
              <Field
                label="执行时配方哈希（可选）"
                hint={`填执行这批证据时所依据的配方 content_hash（当前配方为 ${r.content_hash.slice(0, 8)}…）：与当前哈希不一致时，生成的收据会带「漂移」标记，提示证据基于旧版配方；留空则不做漂移比对`}
              >
                <input
                  aria-label={`配方${r.id}执行时哈希`}
                  className="font-mono2 w-full rounded-md border px-3 py-2 text-sm"
                  style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                  placeholder={r.content_hash}
                  value={evidenceHash}
                  onChange={(e) => setEvidenceHash(e.target.value)}
                />
              </Field>
              {importErr ? (
                <p className="mt-2 whitespace-pre-wrap text-sm" style={{ color: "var(--danger)" }}>
                  {importErr}
                </p>
              ) : null}
              {importOk ? (
                <p className="mt-2 text-sm" style={{ color: "var(--ok)" }}>
                  已导入：生成了一条关联本配方的时刻验证收据，见上方执行记录。
                  {importDrift
                    ? "注意：传入的执行时哈希与配方当前哈希不一致，这条收据已带「漂移」标记。"
                    : ""}
                </p>
              ) : null}
              <div className="mt-3 flex gap-2">
                <PrimaryButton
                  disabled={!evidenceText.trim() || importEvidence.isPending}
                  onClick={() => importEvidence.mutate()}
                >
                  导入并生成收据
                </PrimaryButton>
                <GhostButton onClick={() => setImportOpen(false)}>收起</GhostButton>
              </div>
            </div>
          ) : (
            <GhostButton
              onClick={() => {
                setImportOpen(true);
                setImportOk(false);
                setImportErr("");
              }}
            >
              ＋ 导入执行证据
            </GhostButton>
          )}
        </div>
      </div>
    </div>
  );
}

// 视觉规划区内的「三维配方」分区（按当前项目切换）：配方全文存导演台，保存时服务端按 67js.scene 契约校验
function Recipes3dSection({ projectId }: { projectId: number }) {
  const invalidate = useInvalidate();
  const list = useQuery({
    queryKey: ["recipes3d", projectId],
    queryFn: () => api.listRecipes3d({ project_id: projectId }),
  });
  const recipes: Recipe3d[] = list.data?.recipes ?? [];
  const receiptsQ = useQuery({
    queryKey: ["receipts", projectId],
    queryFn: () => api.listReceipts({ project_id: projectId }),
  });
  const allReceipts: Receipt[] = receiptsQ.data?.receipts ?? [];
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [title, setTitle] = useState("");
  const [jsonText, setJsonText] = useState("");
  const [err, setErr] = useState("");

  const upsert = useMutation({
    mutationFn: async () =>
      await api.upsertRecipe3d({
        id: typeof editing === "number" ? editing : undefined,
        project_id: projectId,
        title: title.trim(),
        recipe_json: jsonText,
      }),
    onSuccess: () => {
      setEditing(null);
      setErr("");
      invalidate();
    },
    onError: (e) => setErr(String(e)),
  });

  const startNew = (withTemplate: boolean) => {
    setEditing("new");
    setTitle("");
    setJsonText(withTemplate ? RECIPE3D_TEMPLATE : "");
    setErr("");
  };
  const startEdit = (r: Recipe3d) => {
    setEditing(r.id);
    setTitle(r.title);
    setJsonText(JSON.stringify(r.recipe, null, 2));
    setErr("");
  };

  return (
    <div id="plan-recipes3d" className="mt-10">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-xl font-bold">三维配方（67js）</h3>
        <div className="flex gap-2">
          <GhostButton onClick={() => startNew(true)}>＋ 载入立方体模板新建</GhostButton>
          <GhostButton onClick={() => startNew(false)}>＋ 空白新建</GhostButton>
        </div>
      </div>
      <p className="mb-4 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        项目级 67js.scene 配方：三张以 id 互相引用的表（geometries / materials / nodes）。
        保存时服务端按契约校验——format 必须为 67js.scene、schemaVersion 必须为 1、表内 id 唯一、
        节点的 parent / geometry / material 引用必须存在，不合格会被拒绝并逐条列出问题；
        顶层未知字段只警告不拦截。任务包只带配方的 id、三表计数与关联收据数（receiptCount），执行者按 id 取全文，
        经已接通的 67js MCP（scene_create → scene_look / scene_review → scene_render_submit）执行。
        执行完成后把产物证据粘回配方卡的「导入执行证据」，会生成一条关联本配方的时刻验证收据，出现在卡下「执行记录」里。
      </p>

      {err && editing === null ? (
        <p className="mb-3 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
      ) : null}

      <div className="space-y-3">
        {recipes.map((r) => (
          <Recipe3dCard
            key={r.id}
            r={r}
            receipts={allReceipts.filter((rc) => rc.recipe_id === r.id)}
            onEdit={startEdit}
          />
        ))}
        {recipes.length === 0 && list.isSuccess ? (
          <EmptyNote>
            这个项目还没有三维配方。点「载入立方体模板新建」从已验证的文档原例开始，或空白粘贴一份 67js.scene JSON。
          </EmptyNote>
        ) : null}
      </div>

      {editing !== null ? (
        <div
          className="mt-4 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
        >
          <p className="font-display text-lg font-bold">
            {editing === "new" ? "新增三维配方" : "编辑三维配方"}
          </p>
          <div className="mt-3 max-w-xl">
            <Field label="配方标题（必填）">
              <TextInput
                aria-label="三维配方标题"
                placeholder="如：开场立方体场景"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-3">
            <Field label="配方 JSON（67js.scene）" hint="保存时服务端逐条校验，问题会列在下方">
              <TextArea
                aria-label="三维配方 JSON"
                rows={14}
                className="font-mono2 w-full rounded-md border px-3 py-2 text-sm"
                placeholder={'{\n  "format": "67js.scene",\n  "schemaVersion": 1,\n  "geometries": [],\n  "materials": [],\n  "nodes": []\n}'}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-2 flex gap-2">
            <GhostButton onClick={() => setJsonText(RECIPE3D_TEMPLATE)}>
              载入立方体模板
            </GhostButton>
          </div>
          {err ? (
            <p className="mt-3 whitespace-pre-wrap text-sm" style={{ color: "var(--danger)" }}>
              {err}
            </p>
          ) : null}
          <div className="mt-4 flex gap-2">
            <PrimaryButton
              disabled={!title.trim() || !jsonText.trim() || upsert.isPending}
              onClick={() => upsert.mutate()}
            >
              保存配方
            </PrimaryButton>
            <GhostButton onClick={() => setEditing(null)}>取消</GhostButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PlanModule({
  projectId,
  setProjectId,
  focus,
}: {
  projectId: number | null;
  setProjectId: (id: number) => void;
  focus?: { anchor: string; nonce: number } | null;
}) {
  const invalidate = useInvalidate();
  // 下一步建议跳转锚点：切到本模块后滚动到目标区（scenes / taskpack / recipes3d）
  useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => {
      document
        .getElementById(`plan-${focus.anchor}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 400);
    return () => clearTimeout(t);
  }, [focus]);
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  const projectList: Project[] = projects.data?.projects ?? [];
  const activeId = projectId ?? projectList[0]?.id ?? null;

  const scenes = useQuery({
    queryKey: ["scenes", activeId],
    queryFn: () => api.listScenes({ project_id: activeId ?? 0 }),
    enabled: activeId !== null,
  });
  const sceneList: Scene[] = scenes.data?.scenes ?? [];
  const fps = scenes.data?.fps ?? 30;
  // 能力列表（标记载荷的着重技能下拉用，与批注表单同口径：按 slug 引用）
  const planCaps = useQuery({
    queryKey: ["capabilities"],
    queryFn: () => api.listCapabilities({}),
  });
  const planCapList: Capability[] = planCaps.data?.capabilities ?? [];

  const [fpsDraft, setFpsDraft] = useState("");
  const [fpsDirty, setFpsDirty] = useState(false);
  useEffect(() => {
    if (!fpsDirty) setFpsDraft(String(fps));
  }, [fps, fpsDirty, activeId]);
  const saveFps = useMutation({
    mutationFn: async () =>
      await api.setProjectFps({
        project_id: activeId ?? 0,
        fps: Math.min(120, Math.max(1, intOr(fpsDraft, 30))),
      }),
    onSuccess: () => {
      setFpsDirty(false);
      invalidate();
    },
  });

  // 项目级格式列表（事件按格式逐个计算再保守合并：In 取最早、Settled 取最晚、Out 取最早）
  const formats = scenes.data?.formats ?? ["wide", "vertical"];
  const [formatsDraft, setFormatsDraft] = useState<string[]>([]);
  const [formatsDirty, setFormatsDirty] = useState(false);
  useEffect(() => {
    if (!formatsDirty) setFormatsDraft(formats);
  }, [formats, formatsDirty, activeId]);
  const saveFormats = useMutation({
    mutationFn: async () =>
      await api.setProjectFormats({
        project_id: activeId ?? 0,
        formats: formatsDraft.map((s) => s.trim()).filter(Boolean),
      }),
    onSuccess: () => {
      setFormatsDirty(false);
      invalidate();
    },
  });
  const formatsTrimmed = formatsDraft.map((s) => s.trim()).filter(Boolean);
  const formatsInvalid =
    formatsTrimmed.length === 0 ||
    new Set(formatsTrimmed).size !== formatsTrimmed.length ||
    formatsTrimmed.some((f) => !/^[A-Za-z][A-Za-z0-9_-]*$/.test(f));

  const [fmtOpen, setFmtOpen] = useState<number | null>(null);

  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [form, setForm] = useState<SceneFormState>(emptySceneForm);
  const [formErr, setFormErr] = useState("");
  // 渐进折叠状态（不持久化，默认收起）：每图层「高级时序」按下标、场景级「高级细项」一个开关
  const [layerAdvOpen, setLayerAdvOpen] = useState<Record<number, boolean>>({});
  const [detailOpen, setDetailOpen] = useState(false);
  const [pack, setPack] = useState("");
  const [copied, setCopied] = useState(false);
  // 任务包经验注入摘要（从生成的任务包 JSON 里解析 lessons / knownFailures 两段，透明展示带入了什么）
  const [packMatch, setPackMatch] = useState<{
    lessons: { id: number; rule: string; matchedBy: string[] }[];
    knownFailures: { id: number; rule: string; matchedBy: string[] }[];
  } | null>(null);

  const upsert = useMutation({
    mutationFn: async () =>
      await api.upsertScene({
        id: typeof editing === "number" ? editing : undefined,
        project_id: activeId ?? 0,
        title: form.title.trim(),
        slug: form.slug.trim(),
        dur_frames: Math.max(0, intOr(form.durFrames, 0)),
        intent: form.intent,
        style: form.style,
        camera: form.camera,
        motion: form.motion,
        material: form.material,
        sound: form.sound,
        keep: form.keep,
        avoid: form.avoid,
        layers: form.layers.map((l) => ({
          id: l.id.trim(),
          type: l.type,
          content: l.content,
          at: { x: clamp01(numOr(l.x, 0.5)), y: clamp01(numOr(l.y, 0.5)) },
          in: l.inPreset
            ? {
                preset: l.inPreset,
                at: intOr(l.inAt, 0),
                dur: Math.max(0, intOr(l.inDur, 0)),
                stagger: l.staggerBy
                  ? {
                      by: l.staggerBy,
                      each: Math.max(0, intOr(l.staggerEach, 0)),
                      from: l.staggerFrom,
                    }
                  : null,
                spring: l.springOn
                  ? {
                      damping: posOr(l.springDamping, 14),
                      stiffness: posOr(l.springStiffness, 120),
                      mass: posOr(l.springMass, 1),
                    }
                  : null,
                unitCount:
                  l.unitCount.trim() === ""
                    ? null
                    : Math.max(0, intOr(l.unitCount, 0)),
              }
            : null,
          out: l.outPreset
            ? { preset: l.outPreset, at: intOr(l.outAt, 0), dur: Math.max(0, intOr(l.outDur, 0)) }
            : null,
          formats: formToFormats(l),
        })),
        marks: form.marks.map((m) => ({
          name: m.name.trim(),
          frame: intOr(m.frame, 0),
          note: m.note,
          prompt: m.prompt.trim(),
          skillId: m.skillId.trim(),
        })),
        cues: form.cues.map((c) => ({
          id: c.id.trim(),
          kind: c.kind,
          file: c.file,
          at: c.at.trim() || "0s",
          gain: Math.min(1, Math.max(0, numOr(c.gain, 0.8))),
          fadeOut: Math.max(0, numOr(c.fadeOut, 0)),
        })),
        guide_ids: form.guideIds,
      }),
    onSuccess: () => {
      setEditing(null);
      setForm(emptySceneForm);
      setFormErr("");
      invalidate();
    },
    onError: (e) => setFormErr(String(e)),
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteScene({ id }),
    onSuccess: () => invalidate(),
  });
  const gen = useMutation({
    mutationFn: async () => await api.buildTaskPack({ project_id: activeId ?? 0 }),
    onSuccess: (r) => {
      setPack(r.json);
      setCopied(false);
      try {
        const parsed: unknown = JSON.parse(r.json);
        const o =
          parsed && typeof parsed === "object"
            ? (parsed as Record<string, unknown>)
            : {};
        const pick = (v: unknown) =>
          (Array.isArray(v) ? v : []).flatMap((x) => {
            if (!x || typeof x !== "object") return [];
            const e = x as Record<string, unknown>;
            return [
              {
                id: typeof e.id === "number" ? e.id : 0,
                rule: typeof e.rule === "string" ? e.rule : "",
                matchedBy: (Array.isArray(e.matchedBy) ? e.matchedBy : []).filter(
                  (t): t is string => typeof t === "string",
                ),
              },
            ];
          });
        setPackMatch({
          lessons: pick(o.lessons),
          knownFailures: pick(o.knownFailures),
        });
      } catch {
        setPackMatch(null);
      }
    },
  });

  // 以当前任务包快照生成执行单（快照冻结，之后改规划不影响它）
  const [runTitle, setRunTitle] = useState("");
  const [runChecks, setRunChecks] = useState("");
  const [newRun, setNewRun] = useState<{ id: number; title: string; projectId: number } | null>(null);
  const createRun = useMutation({
    mutationFn: async (projectId: number) =>
      await api.createRun({ project_id: projectId, title: runTitle,
        acceptance_checks: runChecks.split(/\r?\n/).map(line => line.trim()).filter(Boolean) }),
    onSuccess: (r, projectId) => {
      setRunTitle("");
      setRunChecks("");
      setNewRun({ ...r, projectId });
      invalidate();
    },
  });

  const startEdit = (s: Scene) => {
    setFormErr("");
    setLayerAdvOpen({});
    setDetailOpen(false);
    setEditing(s.id);
    setForm({
      title: s.title,
      slug: s.slug,
      durFrames: String(s.dur_frames),
      intent: s.intent,
      style: s.style,
      camera: s.camera,
      motion: s.motion,
      material: s.material,
      sound: s.sound,
      keep: s.keep,
      avoid: s.avoid,
      layers: s.layers.map(layerToForm),
      marks: s.marks.map((m) => ({
        name: m.name,
        frame: String(m.frame),
        note: m.note,
        prompt: m.prompt ?? "",
        skillId: m.skillId ?? "",
      })),
      cues: s.cues.map((c) => ({
        id: c.id,
        kind: c.kind,
        file: c.file,
        at: c.at,
        gain: String(c.gain),
        fadeOut: String(c.fadeOut),
      })),
      guideIds: s.guides.map((g) => g.id),
    });
  };

  // 表单内即时校验：地址格式与同项目唯一、图层 id 唯一、标记名不与派生时刻冲突
  const slugVal = form.slug.trim();
  const slugTaken = sceneList.some(
    (s) => s.slug === slugVal && slugVal !== "" && s.id !== editing,
  );
  const slugBad = slugVal !== "" && !/^[A-Za-z][A-Za-z0-9_-]*$/.test(slugVal);
  const layerIds = form.layers.map((l) => l.id.trim()).filter(Boolean);
  const layerDup = new Set(layerIds).size !== layerIds.length;
  const derivedNames = new Set(form.layers.flatMap(layerFormMoments));
  const markNames = form.marks.map((m) => m.name.trim()).filter(Boolean);
  const markDup = new Set(markNames).size !== markNames.length;
  const markClash = markNames.some((n) => derivedNames.has(n));
  const cueIds = form.cues.map((c) => c.id.trim()).filter(Boolean);
  const cueDup = new Set(cueIds).size !== cueIds.length;
  const formInvalid =
    // 必填压减：新建只要求意图 why（标题/地址留空由服务端自动生成）；编辑既有场景仍要求标题
    (editing === "new" ? !form.intent.trim() : !form.title.trim()) ||
    slugTaken ||
    slugBad ||
    layerDup ||
    markDup ||
    markClash ||
    cueDup ||
    form.layers.some((l) => !l.id.trim()) ||
    form.marks.some((m) => !m.name.trim()) ||
    form.cues.some((c) => !c.id.trim());

  const setLayer = (i: number, patch: Partial<LayerForm>) =>
    setForm((f) => ({
      ...f,
      layers: f.layers.map((l, j) => (j === i ? { ...l, ...patch } : l)),
    }));
  const setMark = (i: number, patch: Partial<MarkForm>) =>
    setForm((f) => ({
      ...f,
      marks: f.marks.map((m, j) => (j === i ? { ...m, ...patch } : m)),
    }));
  const setCue = (i: number, patch: Partial<CueForm>) =>
    setForm((f) => ({
      ...f,
      cues: f.cues.map((c, j) => (j === i ? { ...c, ...patch } : c)),
    }));

  const formFps = Math.max(1, intOr(fpsDraft, fps));
  const formDurSec =
    intOr(form.durFrames, 0) > 0
      ? (intOr(form.durFrames, 0) / formFps).toFixed(1)
      : null;

  return (
    <div>
      <SectionTitle
        right={
          activeId !== null ? (
            <PrimaryButton onClick={() => gen.mutate()} disabled={gen.isPending}>
              生成任务包 JSON
            </PrimaryButton>
          ) : undefined
        }
      >
        视觉规划
      </SectionTitle>

      <p className="mb-5 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        本模块的数据模型源自 <strong style={{ color: "var(--text)" }}>MotionHarness</strong> 的
        film.mograph.json 约定：一部片是一个结构化文件，每个场景有稳定地址 id、场景下有图层，
        每个值都能用 <span className="font-mono2">{"<scene>.<layer>.<路径>"}</span> 寻址（如 hook.line.size）；
        每个图层自动派生 <span className="font-mono2">{"<layer>In / <layer>Settled / <layer>Out"}</span> 时刻名，
        场景时长（帧）与声音 cue 也都是数据。Settled 是实测停稳：算入 stagger 逐单元延迟，
        入场选 spring 时由服务端按帧模拟弹簧停稳（dur 不再算数）；项目有多个格式时，
        事件先按格式逐个计算再保守合并（In 取最早、Settled 取最晚、Out 取最早），
        保证在 Settled 那一帧所有格式都已落定。
      </p>

      <div className="mb-5 flex flex-wrap items-end gap-4">
        <div className="w-full max-w-sm">
          <Field label="所属项目">
            <Select
              aria-label="规划所属项目"
              value={activeId ?? ""}
              onChange={(e) => setProjectId(Number(e.target.value))}
            >
              {projectList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {activeId !== null ? (
          <div className="flex items-end gap-2">
            <div className="w-28">
              <Field label="项目帧率 fps" hint="时长按帧存、按此换算秒">
                <TextInput
                  aria-label="项目帧率 fps"
                  type="number"
                  min={1}
                  max={120}
                  value={fpsDraft}
                  onChange={(e) => {
                    setFpsDraft(e.target.value);
                    setFpsDirty(true);
                  }}
                />
              </Field>
            </div>
            <GhostButton
              onClick={() => saveFps.mutate()}
              ariaLabel="保存帧率"
            >
              保存帧率
            </GhostButton>
          </div>
        ) : null}
        {activeId !== null ? (
          <div className="w-full max-w-xl">
            <Field
              label="格式 formats"
              hint="事件按格式逐个计算再合并：In 取最早、Settled 取最晚、Out 取最早"
            >
              <div className="space-y-2">
                {formatsDraft.map((f, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <TextInput
                      aria-label={`格式${i + 1}名称`}
                      placeholder="如 wide / vertical"
                      value={f}
                      onChange={(e) => {
                        setFormatsDraft((d) =>
                          d.map((x, j) => (j === i ? e.target.value : x)),
                        );
                        setFormatsDirty(true);
                      }}
                    />
                    <GhostButton
                      danger
                      ariaLabel={`删除格式${i + 1}`}
                      onClick={() => {
                        setFormatsDraft((d) => d.filter((_, j) => j !== i));
                        setFormatsDirty(true);
                      }}
                    >
                      删除
                    </GhostButton>
                  </div>
                ))}
                <div className="flex gap-2">
                  <GhostButton
                    onClick={() => {
                      setFormatsDraft((d) => [...d, ""]);
                      setFormatsDirty(true);
                    }}
                  >
                    ＋ 加格式
                  </GhostButton>
                  <GhostButton
                    onClick={() => {
                      if (!formatsInvalid) saveFormats.mutate();
                    }}
                    ariaLabel="保存格式列表"
                  >
                    保存格式
                  </GhostButton>
                </div>
                {formatsInvalid ? (
                  <p className="text-sm" style={{ color: "var(--danger)" }}>
                    格式至少保留一项，名称须以英文字母开头、只含字母数字下划线连字符且不能重复。
                  </p>
                ) : null}
              </div>
            </Field>
          </div>
        ) : null}
      </div>

      {activeId !== null ? (
        <div
          id="plan-taskpack"
          className="mb-5 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
        >
          <p className="text-sm font-semibold">生成执行单</p>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
            将当前创作计划和本次验收项保存为执行单快照。标题留空时使用项目名和执行单序号。
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <Field label="执行单标题（可选）">
                <TextInput
                  aria-label="执行单标题"
                  placeholder="留空自动生成，如：骗局：从毛孔到破口 · 执行单 #1"
                  value={runTitle}
                  onChange={(e) => setRunTitle(e.target.value)}
                />
              </Field>
            </div>
            <PrimaryButton
              disabled={createRun.isPending}
              onClick={() => createRun.mutate(activeId)}
            >
              生成执行单
            </PrimaryButton>
          </div>
          <div className="mt-3"><Field label="本次验收项（可选，每行一项）">
            <textarea className="w-full rounded border p-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
              aria-label="本次验收项" rows={2} value={runChecks} onChange={event => setRunChecks(event.target.value)} />
          </Field></div>
          {createRun.isError ? <p role="alert" className="settings-error">生成执行单失败。{String(createRun.error)}</p> : null}
          {newRun?.projectId === activeId ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <p role="status">已生成「{newRun.title}」</p>
              <a className="app-button" href={`?module=overview&run=${newRun.id}`}>查看 AI 执行进度 →</a>
            </div>
          ) : null}
        </div>
      ) : null}

      {activeId === null ? (
        <EmptyNote>先在「创作项目」里建一个项目，再为它做视觉规划。</EmptyNote>
      ) : (
        <>
          <div id="plan-scenes" className="space-y-3">
            {sceneList.map((s) => (
              <div
                key={s.id}
                className="rounded-lg border p-4"
                style={{ background: "var(--surface)", borderColor: "var(--border)" }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-display text-lg font-bold">
                    <span className="font-mono2 mr-2 text-sm" style={{ color: "var(--accent)" }}>
                      {s.slug}
                    </span>
                    {s.title}
                    <span className="font-mono2 ml-3 text-xs font-normal" style={{ color: "var(--dim)" }}>
                      {s.dur_frames > 0
                        ? `dur ${s.dur_frames}f${s.dur_seconds !== null ? ` · ${s.dur_seconds}s` : ""}`
                        : "dur 未设定"}
                    </span>
                  </p>
                  <div className="flex gap-2">
                    <GhostButton onClick={() => startEdit(s)}>编辑</GhostButton>
                    <GhostButton danger onClick={() => del.mutate(s.id)}>
                      删除
                    </GhostButton>
                  </div>
                </div>
                <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                  {SCENE_FIELDS.map((f) => (
                    <div key={f.key} className="flex gap-2">
                      <dt className="shrink-0" style={{ color: "var(--dim)" }}>
                        {f.label}
                      </dt>
                      <dd className="min-w-0 whitespace-pre-wrap">
                        {s[f.key] || "—"}
                      </dd>
                    </div>
                  ))}
                </dl>

                {s.layers.length > 0 ? (
                  <div className="mt-4">
                    <p className="mb-2 text-sm font-semibold">图层</p>
                    <ul className="space-y-1.5 text-sm">
                      {s.layers.map((l) => (
                        <li key={l.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <span className="font-mono2" style={{ color: "var(--accent)" }}>
                            {s.slug}.{l.id}
                          </span>
                          <Badge>{LAYER_TYPE_LABEL[l.type]}</Badge>
                          <span className="min-w-0">{l.content || "—"}</span>
                          <span className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>
                            at ({l.at.x}, {l.at.y})
                            {l.in ? ` · in ${l.in.preset}@${l.in.at}+${l.in.dur}f` : ""}
                            {l.out ? ` · out ${l.out.preset}@${l.out.at}+${l.out.dur}f` : ""}
                            {l.in?.stagger
                              ? ` · stagger ${l.in.stagger.by}×${l.units} each ${l.in.stagger.each}/${l.in.stagger.from}`
                              : ""}
                            {l.in?.spring
                              ? ` · spring 停稳 ${l.spring_frames ?? "—"}f（d${l.in.spring.damping}/k${l.in.spring.stiffness}/m${l.in.spring.mass}）`
                              : ""}
                            {Object.keys(l.formats).length > 0
                              ? ` · 分格式覆盖：${Object.keys(l.formats).join("、")}`
                              : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="mt-4">
                  <p className="mb-2 text-sm font-semibold">地址清单</p>
                  <div className="flex flex-wrap gap-1.5">
                    {s.addresses.map((a) => (
                      <Chip key={a} accent={a === s.slug}>{a}</Chip>
                    ))}
                  </div>
                </div>

                <div className="mt-3">
                  <p className="mb-2 text-sm font-semibold">
                    标记
                    <span className="ml-2 text-xs font-normal" style={{ color: "var(--dim)" }}>
                      图层派生 In/Settled/Out（帧数为多格式保守合并后的值）+ 自定义标记，可用「标记名+帧」引用，如 ruleIn+6
                    </span>
                  </p>
                  {s.events.length > 0 || s.marks.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {s.events.map((e) => (
                        <Chip key={e.name} accent={e.name.endsWith("Settled")}>
                          {s.slug}.{e.name} · {e.frame}f
                        </Chip>
                      ))}
                      {s.marks.map((m) => (
                        <span key={m.name} className="inline-flex items-center gap-1 text-xs" style={{ color: "var(--dim)" }}>
                          {s.slug}.{m.name} = {m.frame >= 0 ? `+${m.frame}f` : `${m.frame}f`}
                          {m.note ? `（${m.note}）` : ""}
                          {m.prompt ? <Badge tone="accent">◆ 提示词</Badge> : null}
                          {m.skillId ? <Badge tone="accent">技能 {m.skillId}</Badge> : null}
                        </span>
                      ))}
                      {s.events.length > 0 && formats.length > 1 ? (
                        <GhostButton
                          onClick={() => setFmtOpen(fmtOpen === s.id ? null : s.id)}
                          ariaLabel={`展开场景${s.slug}分格式时刻`}
                        >
                          {fmtOpen === s.id ? "收起分格式" : "分格式时刻"}
                        </GhostButton>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-sm" style={{ color: "var(--dim)" }}>
                      暂无标记 — 给场景加图层后会自动派生时刻标记。
                    </p>
                  )}
                  {fmtOpen === s.id && s.events.length > 0 ? (
                    <div className="mt-2 overflow-x-auto">
                      <table className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>
                        <thead>
                          <tr>
                            <th className="px-2 py-1 text-left font-normal">事件</th>
                            {formats.map((f) => (
                              <th key={f} className="px-2 py-1 text-left font-normal">{f}</th>
                            ))}
                            <th className="px-2 py-1 text-left font-normal" style={{ color: "var(--accent)" }}>
                              合并
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {s.events.map((e) => (
                            <tr key={e.name}>
                              <td className="px-2 py-1">{e.name}</td>
                              {formats.map((f) => (
                                <td key={f} className="px-2 py-1">
                                  {e.by_format[f] != null ? `${e.by_format[f]}f` : "—"}
                                </td>
                              ))}
                              <td className="px-2 py-1" style={{ color: "var(--text)" }}>
                                {e.frame}f
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="mt-1 text-xs" style={{ color: "var(--dim)" }}>
                        合并规则：In 取各格式最早、Settled 取最晚、Out 取最早。
                      </p>
                    </div>
                  ) : null}
                </div>

                {s.cues.length > 0 ? (
                  <div className="mt-3">
                    <p className="mb-2 text-sm font-semibold">声音 cue</p>
                    <ul className="space-y-1 text-sm">
                      {s.cues.map((c) => (
                        <li key={c.id} className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>
                          {c.id} · {c.kind} · {c.file || "（未填文件）"} · at {c.at} · gain {c.gain} · fadeOut {c.fadeOut}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {s.guides.length > 0 ? (
                  <div className="mt-3">
                    <p className="mb-2 text-sm font-semibold">参考指南</p>
                    <ul className="space-y-1 text-sm">
                      {s.guides.map((g) => (
                        <li key={g.id} className="flex flex-wrap items-baseline gap-x-2">
                          <span>{g.title}</span>
                          <Badge>{g.category}</Badge>
                          <span className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>
                            guides/{g.id}.md
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ))}
            {sceneList.length === 0 ? (
              <EmptyNote>这个项目还没有场景卡。点下方「＋ 新增场景」添加第一张。</EmptyNote>
            ) : null}
          </div>

          {editing === null ? (
            <div className="mt-4">
              <PrimaryButton
                onClick={() => {
                  setEditing("new");
                  setFormErr("");
                  setForm({ ...emptySceneForm });
                  setLayerAdvOpen({});
                  setDetailOpen(false);
                }}
              >
                ＋ 新增场景
              </PrimaryButton>
            </div>
          ) : (
            <div
              className="mt-4 rounded-lg border p-4"
              style={{ background: "var(--surface)", borderColor: "var(--accent-dim)" }}
            >
              <p className="font-display mb-3 text-lg font-bold">
                {editing === "new" ? "新增场景卡" : "编辑场景卡"}
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field
                  label={
                    editing === "new"
                      ? "场景标题（可选，留空自动生成）"
                      : "场景标题（必填）"
                  }
                >
                  <TextInput
                    aria-label="场景标题"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                  />
                </Field>
                <Field
                  label="场景地址 id"
                  hint="留空自动生成 scene-序号；稳定地址，可改，同项目内唯一"
                >
                  <TextInput
                    aria-label="场景地址 id"
                    placeholder="如 hook"
                    value={form.slug}
                    onChange={(e) => setForm({ ...form, slug: e.target.value })}
                  />
                </Field>
                <Field
                  label="时长 dur（帧）"
                  hint={formDurSec ? `≈ ${formDurSec}s @ ${formFps}fps` : "0 = 未设定"}
                >
                  <TextInput
                    aria-label="场景时长帧数"
                    type="number"
                    min={0}
                    value={form.durFrames}
                    onChange={(e) => setForm({ ...form, durFrames: e.target.value })}
                  />
                </Field>
              </div>
              {slugBad ? (
                <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
                  地址须以英文字母开头，只含字母、数字、下划线与连字符。
                </p>
              ) : null}
              {slugTaken ? (
                <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
                  地址「{slugVal}」已被同项目其他场景占用。
                </p>
              ) : null}
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {SCENE_FIELDS.map((f) => (
                  <Field
                    key={f.key}
                    label={
                      f.key === "intent" && editing === "new"
                        ? "表达意图（why · 新建必填）"
                        : f.label
                    }
                  >
                    <TextArea
                      aria-label={`场景${f.label}`}
                      rows={f.rows}
                      value={form[f.key]}
                      onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                    />
                  </Field>
                ))}
              </div>

              {/* 参考指南挂载（Modern Web Guidance 知识面） */}
              <GuideAttach
                guideIds={form.guideIds}
                onChange={(ids) => setForm({ ...form, guideIds: ids })}
                sceneText={[
                  form.intent,
                  form.style,
                  form.camera,
                  form.motion,
                  form.material,
                  form.sound,
                  form.keep,
                  form.avoid,
                  ...form.layers.map((l) => l.content),
                ].join(" ")}
              />

              {/* 图层编辑 */}
              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-semibold">
                    图层
                    <span className="ml-2 text-xs font-normal" style={{ color: "var(--dim)" }}>
                      地址 {slugVal || "scene"}.{"<layer>"}；位置 at 为画面分数 0..1；入场/出场为预设名 + 起始帧 + 时长帧
                    </span>
                  </p>
                  <GhostButton
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        layers: [
                          ...f.layers,
                          {
                            ...emptyLayerForm,
                            id: nextName(
                              "layer",
                              new Set(f.layers.map((x) => x.id.trim())),
                            ),
                          },
                        ],
                      }))
                    }
                  >
                    ＋ 加图层
                  </GhostButton>
                </div>
                {layerDup ? (
                  <p className="mb-2 text-sm" style={{ color: "var(--danger)" }}>
                    图层 id 在同一场景内不能重复。
                  </p>
                ) : null}
                <div className="space-y-3">
                  {form.layers.map((l, i) => (
                    <div
                      key={i}
                      className="rounded-md border p-3"
                      style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
                    >
                      <div className="grid gap-2 sm:grid-cols-4">
                        <Field label="图层 id">
                          <TextInput
                            aria-label={`图层${i + 1} id`}
                            placeholder="如 line"
                            value={l.id}
                            onChange={(e) => setLayer(i, { id: e.target.value })}
                          />
                        </Field>
                        <Field label="类型">
                          <Select
                            aria-label={`图层${i + 1}类型`}
                            value={l.type}
                            onChange={(e) =>
                              setLayer(i, { type: e.target.value as Layer["type"] })
                            }
                          >
                            <option value="text">文字</option>
                            <option value="shape">图形</option>
                            <option value="image">画面</option>
                            <option value="other">其他</option>
                          </Select>
                        </Field>
                        <Field label="位置 x（0..1）">
                          <TextInput
                            aria-label={`图层${i + 1}位置 x`}
                            type="number"
                            step="0.01"
                            min={0}
                            max={1}
                            value={l.x}
                            onChange={(e) => setLayer(i, { x: e.target.value })}
                          />
                        </Field>
                        <Field label="位置 y（0..1）">
                          <TextInput
                            aria-label={`图层${i + 1}位置 y`}
                            type="number"
                            step="0.01"
                            min={0}
                            max={1}
                            value={l.y}
                            onChange={(e) => setLayer(i, { y: e.target.value })}
                          />
                        </Field>
                      </div>
                      <div className="mt-2">
                        <Field label="内容说明">
                          <TextInput
                            aria-label={`图层${i + 1}内容说明`}
                            placeholder="如 主标题文案 / 金色分隔线"
                            value={l.content}
                            onChange={(e) => setLayer(i, { content: e.target.value })}
                          />
                        </Field>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-3">
                        <Field label="入场预设（空 = 无）">
                          <Select
                            aria-label={`图层${i + 1}入场预设`}
                            value={l.inPreset}
                            onChange={(e) => setLayer(i, { inPreset: e.target.value })}
                          >
                            <option value="">无入场</option>
                            {IN_PRESETS.map((p) => (
                              <option key={p} value={p}>{p}</option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="入场起始帧 at">
                          <TextInput
                            aria-label={`图层${i + 1}入场起始帧`}
                            type="number"
                            value={l.inAt}
                            onChange={(e) => setLayer(i, { inAt: e.target.value })}
                          />
                        </Field>
                        <Field label="入场时长 dur（帧）">
                          <TextInput
                            aria-label={`图层${i + 1}入场时长`}
                            type="number"
                            min={0}
                            value={l.inDur}
                            onChange={(e) => setLayer(i, { inDur: e.target.value })}
                          />
                        </Field>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-3">
                        <Field label="出场预设（空 = 留到场景结束）">
                          <Select
                            aria-label={`图层${i + 1}出场预设`}
                            value={l.outPreset}
                            onChange={(e) => setLayer(i, { outPreset: e.target.value })}
                          >
                            <option value="">无出场</option>
                            {OUT_PRESETS.map((p) => (
                              <option key={p} value={p}>{p}</option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="出场起始帧 at（负数 = 距结尾）">
                          <TextInput
                            aria-label={`图层${i + 1}出场起始帧`}
                            type="number"
                            value={l.outAt}
                            onChange={(e) => setLayer(i, { outAt: e.target.value })}
                          />
                        </Field>
                        <Field label="出场时长 dur（帧）">
                          <TextInput
                            aria-label={`图层${i + 1}出场时长`}
                            type="number"
                            min={0}
                            value={l.outDur}
                            onChange={(e) => setLayer(i, { outDur: e.target.value })}
                          />
                        </Field>
                      </div>
                      <AdvancedFold
                        label="高级时序"
                        badges={layerAdvBadges(l, formats)}
                        open={!!layerAdvOpen[i]}
                        onToggle={() =>
                          setLayerAdvOpen((s) => ({ ...s, [i]: !s[i] }))
                        }
                      >
                      <div className="grid gap-2 sm:grid-cols-4">
                        <Field label="stagger 逐单元延迟（入场）">
                          <Select
                            aria-label={`图层${i + 1} stagger`}
                            value={l.staggerBy}
                            onChange={(e) =>
                              setLayer(i, { staggerBy: e.target.value as LayerForm["staggerBy"] })
                            }
                          >
                            <option value="">无 stagger</option>
                            <option value="word">按词 word</option>
                            <option value="char">按字 char</option>
                            <option value="line">按行 line</option>
                            <option value="item">按项 item</option>
                          </Select>
                        </Field>
                        <Field label="每单元延迟 each（帧）">
                          <TextInput
                            aria-label={`图层${i + 1} stagger 间隔`}
                            type="number"
                            min={0}
                            value={l.staggerEach}
                            onChange={(e) => setLayer(i, { staggerEach: e.target.value })}
                          />
                        </Field>
                        <Field label="顺序 from">
                          <Select
                            aria-label={`图层${i + 1} stagger 顺序`}
                            value={l.staggerFrom}
                            onChange={(e) =>
                              setLayer(i, { staggerFrom: e.target.value as LayerForm["staggerFrom"] })
                            }
                          >
                            <option value="start">start 从头</option>
                            <option value="end">end 从尾</option>
                            <option value="center">center 从中</option>
                          </Select>
                        </Field>
                        <Field label="单元数覆盖（空 = 按内容推导；item 靠它）">
                          <TextInput
                            aria-label={`图层${i + 1}单元数覆盖`}
                            type="number"
                            min={0}
                            placeholder="自动"
                            value={l.unitCount}
                            onChange={(e) => setLayer(i, { unitCount: e.target.value })}
                          />
                        </Field>
                      </div>
                      <div className="mt-2 grid items-end gap-2 sm:grid-cols-4">
                        <label className="flex min-h-9 items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            aria-label={`图层${i + 1}启用弹簧`}
                            checked={l.springOn}
                            onChange={(e) => setLayer(i, { springOn: e.target.checked })}
                          />
                          spring 弹簧缓动（选了则忽略入场 dur，停稳帧数由服务端模拟实测）
                        </label>
                        <Field label="damping 阻尼">
                          <TextInput
                            aria-label={`图层${i + 1}弹簧阻尼`}
                            type="number"
                            step="0.5"
                            min={0}
                            value={l.springDamping}
                            disabled={!l.springOn}
                            onChange={(e) => setLayer(i, { springDamping: e.target.value })}
                          />
                        </Field>
                        <Field label="stiffness 刚度">
                          <TextInput
                            aria-label={`图层${i + 1}弹簧刚度`}
                            type="number"
                            step="5"
                            min={0}
                            value={l.springStiffness}
                            disabled={!l.springOn}
                            onChange={(e) => setLayer(i, { springStiffness: e.target.value })}
                          />
                        </Field>
                        <Field label="mass 质量">
                          <TextInput
                            aria-label={`图层${i + 1}弹簧质量`}
                            type="number"
                            step="0.1"
                            min={0}
                            value={l.springMass}
                            disabled={!l.springOn}
                            onChange={(e) => setLayer(i, { springMass: e.target.value })}
                          />
                        </Field>
                      </div>
                      {formats.length > 0 ? (
                        <div className="mt-2">
                          <p className="mb-1 text-xs" style={{ color: "var(--dim)" }}>
                            分格式时序覆盖（空 = 继承基础值；只覆盖时序，stagger / spring 不分格式）
                          </p>
                          <div className="space-y-1.5">
                            {formats.map((f) => {
                              const ov = l.fmtOv[f] ?? { inAt: "", inDur: "", outAt: "" };
                              const setOv = (patch: Partial<{ inAt: string; inDur: string; outAt: string }>) =>
                                setLayer(i, { fmtOv: { ...l.fmtOv, [f]: { ...ov, ...patch } } });
                              return (
                                <div key={f} className="grid items-end gap-2 sm:grid-cols-[90px_1fr_1fr_1fr]">
                                  <span className="font-mono2 pb-2 text-xs" style={{ color: "var(--accent)" }}>
                                    {f}
                                  </span>
                                  <Field label="inAt 覆盖">
                                    <TextInput
                                      aria-label={`图层${i + 1}在${f}的入场帧覆盖`}
                                      type="number"
                                      placeholder="继承"
                                      value={ov.inAt}
                                      onChange={(e) => setOv({ inAt: e.target.value })}
                                    />
                                  </Field>
                                  <Field label="inDur 覆盖">
                                    <TextInput
                                      aria-label={`图层${i + 1}在${f}的入场时长覆盖`}
                                      type="number"
                                      min={0}
                                      placeholder="继承"
                                      value={ov.inDur}
                                      onChange={(e) => setOv({ inDur: e.target.value })}
                                    />
                                  </Field>
                                  <Field label="outAt 覆盖">
                                    <TextInput
                                      aria-label={`图层${i + 1}在${f}的出场帧覆盖`}
                                      type="number"
                                      placeholder="继承"
                                      value={ov.outAt}
                                      onChange={(e) => setOv({ outAt: e.target.value })}
                                    />
                                  </Field>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                      </AdvancedFold>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs" style={{ color: "var(--dim)" }}>
                          派生时刻：
                          {layerFormMoments(l).length > 0
                            ? layerFormMoments(l).join(" · ")
                            : "（填图层 id 后自动派生）"}
                          （保存后由服务端实测停稳帧数：含 stagger 最大单元延迟 / spring 模拟，多格式取保守合并）
                        </span>
                        <GhostButton
                          danger
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              layers: f.layers.filter((_, j) => j !== i),
                            }))
                          }
                        >
                          删除图层
                        </GhostButton>
                      </div>
                    </div>
                  ))}
                  {form.layers.length === 0 ? (
                    <p className="text-sm" style={{ color: "var(--dim)" }}>
                      还没有图层。图层是场景里可寻址的东西：一行文字、一块图形、一段画面。
                    </p>
                  ) : null}
                </div>
              </div>

              {/* 自定义标记与声音 cue 的编辑细项：收纳进「高级细项」折叠区，折叠头带计数徽标 */}
              <AdvancedFold
                label="高级细项 · 标记与声音 cue"
                badges={[
                  form.marks.length > 0 ? `${form.marks.length} 个标记` : "",
                  form.marks.some((m) => m.prompt.trim() || m.skillId)
                    ? `${form.marks.filter((m) => m.prompt.trim() || m.skillId).length} 个带载荷`
                    : "",
                  form.cues.length > 0 ? `${form.cues.length} 条 cue` : "",
                ].filter(Boolean)}
                open={detailOpen}
                onToggle={() => setDetailOpen((v) => !v)}
              >
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-semibold">
                    自定义标记
                    <span className="ml-2 text-xs font-normal" style={{ color: "var(--dim)" }}>
                      给场景内某个时刻起名，之后用「标记名+偏移」引用，如 ruleIn+6
                    </span>
                  </p>
                  <GhostButton
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        marks: [
                          ...f.marks,
                          {
                            name: nextName(
                              "mark",
                              new Set(f.marks.map((x) => x.name.trim())),
                            ),
                            frame: "0",
                            note: "",
                            prompt: "",
                            skillId: "",
                          },
                        ],
                      }))
                    }
                  >
                    ＋ 加标记
                  </GhostButton>
                </div>
                {markDup ? (
                  <p className="mb-2 text-sm" style={{ color: "var(--danger)" }}>
                    标记名在同一场景内不能重复。
                  </p>
                ) : null}
                {markClash ? (
                  <p className="mb-2 text-sm" style={{ color: "var(--danger)" }}>
                    标记名与图层派生时刻名（In/Settled/Out）冲突，请换名。
                  </p>
                ) : null}
                <div className="space-y-3">
                  {form.marks.map((m, i) => (
                    <div key={i}>
                      <div className="grid items-end gap-2 sm:grid-cols-[1fr_120px_1fr_auto]">
                        <Field label="标记名">
                          <TextInput
                            aria-label={`标记${i + 1}名称`}
                            placeholder="如 ruleIn"
                            value={m.name}
                            onChange={(e) => setMark(i, { name: e.target.value })}
                          />
                        </Field>
                        <Field label="相对帧偏移">
                          <TextInput
                            aria-label={`标记${i + 1}相对帧`}
                            type="number"
                            value={m.frame}
                            onChange={(e) => setMark(i, { frame: e.target.value })}
                          />
                        </Field>
                        <Field label="备注">
                          <TextInput
                            aria-label={`标记${i + 1}备注`}
                            value={m.note}
                            onChange={(e) => setMark(i, { note: e.target.value })}
                          />
                        </Field>
                        <GhostButton
                          danger
                          ariaLabel={`删除标记${i + 1}`}
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              marks: f.marks.filter((_, j) => j !== i),
                            }))
                          }
                        >
                          删除
                        </GhostButton>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <Field
                          label="提示词 prompt（可选）"
                          hint="带 prompt 的标记会在生成执行单时转成预置指令批注（阻断完成）"
                        >
                          <TextArea
                            aria-label={`标记${i + 1}提示词`}
                            rows={2}
                            value={m.prompt}
                            onChange={(e) => setMark(i, { prompt: e.target.value })}
                          />
                        </Field>
                        <Field
                          label="着重技能（可选）"
                          hint="仅带技能（无 prompt）的标记转成预置强调批注（不阻断）"
                        >
                          <Select
                            aria-label={`标记${i + 1}着重技能`}
                            value={m.skillId}
                            onChange={(e) => setMark(i, { skillId: e.target.value })}
                          >
                            <option value="">不指定技能</option>
                            {planCapList.map((c) => (
                              <option key={c.slug} value={c.slug}>
                                {c.name}（{c.slug}）
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                      {m.prompt.trim() || m.skillId ? (
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {m.prompt.trim() ? <Badge tone="accent">◆ 带提示词</Badge> : null}
                          {m.skillId ? (
                            <Badge tone="accent">
                              着重技能：{planCapList.find((c) => c.slug === m.skillId)?.name ?? m.skillId}
                            </Badge>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              {/* 声音 cue 编辑 */}
              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-semibold">
                    声音 cue
                    <span className="ml-2 text-xs font-normal" style={{ color: "var(--dim)" }}>
                      AudioCue 结构：{"{ id, kind, file, at, gain, fadeOut }"}；at 可写时刻地址，如 lineSettled
                    </span>
                  </p>
                  <GhostButton
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        cues: [
                          ...f.cues,
                          {
                            id: nextName(
                              "cue",
                              new Set(f.cues.map((x) => x.id.trim())),
                            ),
                            kind: "sfx",
                            file: "",
                            at: "0s",
                            gain: "0.8",
                            fadeOut: "0",
                          },
                        ],
                      }))
                    }
                  >
                    ＋ 加 cue
                  </GhostButton>
                </div>
                {cueDup ? (
                  <p className="mb-2 text-sm" style={{ color: "var(--danger)" }}>
                    cue id 在同一场景内不能重复。
                  </p>
                ) : null}
                <div className="space-y-2">
                  {form.cues.map((c, i) => (
                    <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_110px_1.4fr_1fr_90px_90px_auto]">
                      <Field label="cue id">
                        <TextInput
                          aria-label={`声音 cue ${i + 1} id`}
                          placeholder="如 click"
                          value={c.id}
                          onChange={(e) => setCue(i, { id: e.target.value })}
                        />
                      </Field>
                      <Field label="kind">
                        <Select
                          aria-label={`声音 cue ${i + 1}种类`}
                          value={c.kind}
                          onChange={(e) =>
                            setCue(i, { kind: e.target.value as Cue["kind"] })
                          }
                        >
                          <option value="music">music</option>
                          <option value="sfx">sfx</option>
                          <option value="voice">voice</option>
                        </Select>
                      </Field>
                      <Field label="file">
                        <TextInput
                          aria-label={`声音 cue ${i + 1}文件`}
                          placeholder="public/click.mp3"
                          value={c.file}
                          onChange={(e) => setCue(i, { file: e.target.value })}
                        />
                      </Field>
                      <Field label="at">
                        <TextInput
                          aria-label={`声音 cue ${i + 1}时刻`}
                          placeholder="0s / lineSettled"
                          value={c.at}
                          onChange={(e) => setCue(i, { at: e.target.value })}
                        />
                      </Field>
                      <Field label="gain">
                        <TextInput
                          aria-label={`声音 cue ${i + 1}增益`}
                          type="number"
                          step="0.05"
                          min={0}
                          max={1}
                          value={c.gain}
                          onChange={(e) => setCue(i, { gain: e.target.value })}
                        />
                      </Field>
                      <Field label="fadeOut（秒）">
                        <TextInput
                          aria-label={`声音 cue ${i + 1}淡出`}
                          type="number"
                          step="0.1"
                          min={0}
                          value={c.fadeOut}
                          onChange={(e) => setCue(i, { fadeOut: e.target.value })}
                        />
                      </Field>
                      <GhostButton
                        danger
                        ariaLabel={`删除声音 cue ${i + 1}`}
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            cues: f.cues.filter((_, j) => j !== i),
                          }))
                        }
                      >
                        删除
                      </GhostButton>
                    </div>
                  ))}
                </div>
              </div>
              </AdvancedFold>

              {!detailOpen && (markDup || markClash || cueDup) ? (
                <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>
                  「高级细项」里有重复或冲突的名称，展开该区检查后再保存。
                </p>
              ) : null}
              {formErr ? (
                <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{formErr}</p>
              ) : null}
              <div className="mt-4 flex gap-2">
                <PrimaryButton
                  disabled={formInvalid || upsert.isPending}
                  onClick={() => upsert.mutate()}
                >
                  保存场景
                </PrimaryButton>
                <GhostButton onClick={() => setEditing(null)}>取消</GhostButton>
              </div>
            </div>
          )}

          <Recipes3dSection projectId={activeId} />

          <div
            className="mt-10 rounded-lg border p-4"
            style={{ background: "var(--surface)", borderColor: "var(--border)" }}
          >
            <h3 className="font-display mb-3 text-xl font-bold">配色方案</h3>
            <ColorSchemesSection projectId={activeId} />
          </div>

          {pack ? (
            <div className="mt-8">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-xl font-bold">任务包预览</h3>
                <div className="flex gap-2">
                  <GhostButton
                    onClick={async () => setCopied(await copyText(pack))}
                  >
                    {copied ? "已复制 ✓" : "复制 JSON"}
                  </GhostButton>
                  <GhostButton
                    onClick={() =>
                      downloadText(
                        `task-pack-project-${activeId}.json`,
                        pack,
                      )
                    }
                  >
                    下载 JSON
                  </GhostButton>
                </div>
              </div>
              <pre
                className="font-mono2 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border p-4 text-xs"
                style={{ background: "var(--surface)", borderColor: "var(--border)" }}
              >
                {pack}
              </pre>
              <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
                任务包是 mograph 式结构（title / fps / design / scenes），交给 Codex 按包执行：场景以地址 id 标识，含 dur（帧）、why、图层、标记、声音 cue 与 constraints，执行方可用地址与时刻名（如 hook.lineSettled）精确定位每一处修改。
              </p>
              <div
                className="mt-3 rounded-md border px-3 py-2.5 text-sm"
                style={{ borderColor: "var(--border)", background: "var(--surface)" }}
                aria-label="经验注入摘要"
              >
                <span className="font-semibold">经验注入：</span>
                {packMatch && (packMatch.lessons.length > 0 || packMatch.knownFailures.length > 0) ? (
                  <span>
                    {packMatch.lessons.map((l) => (
                      <span key={`v${l.id}`} className="block mt-1">
                        <Badge tone="ok">已验证</Badge>{" "}
                        <span>{l.rule}</span>{" "}
                        <span style={{ color: "var(--dim)" }}>
                          （命中：{l.matchedBy.join("、")}）
                        </span>
                      </span>
                    ))}
                    {packMatch.knownFailures.map((l) => (
                      <span key={`f${l.id}`} className="block mt-1">
                        <Badge tone="danger">失败警告</Badge>{" "}
                        <span>{l.rule}</span>{" "}
                        <span style={{ color: "var(--dim)" }}>
                          （命中：{l.matchedBy.join("、")}）
                        </span>
                      </span>
                    ))}
                  </span>
                ) : (
                  <span style={{ color: "var(--dim)" }}>无经验命中</span>
                )}
                <span className="block mt-1 text-xs" style={{ color: "var(--dim)" }}>
                  组包时以本项目场景文本（意图 / 约束 / 图层内容 / cue 标识）匹配经验触发词：已验证命中进包 lessons 段、失败命中进 knownFailures 段、候选经验不自动带入。
                </span>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

// ---------- 模块 3：执行收据（执行单状态机 + 时刻验证收据） ----------

type CheckRowForm = { result: "pass" | "fail"; note: string };

// 批次覆盖派生徽标（纯展示，不存数据）：同一执行单内，较晚批次的 covers 与较早批次交叠时——
// 较早批次的 covers 被后续批次完全覆盖 →「已被 #N 替代」；部分交叠 →「部分被覆盖（#N）」。
// #N 为覆盖它的最近（最晚）一个有交叠的后续批次序号（时间线序号，从 1 起）。
// 视频按段链式生产时，重渲前段会让旧批次失效，时间线靠这个徽标一眼分清现行版本。
function coverageInfo(
  batches: RunBatch[],
  idx: number,
): { kind: "full" | "partial"; by: number } | null {
  const me = batches[idx];
  if (!me || me.covers.length === 0) return null;
  const mine = new Set(me.covers);
  const covered = new Set<string>();
  let nearest = -1;
  for (let j = idx + 1; j < batches.length; j++) {
    const b = batches[j];
    if (!b) continue;
    let hit = false;
    for (const c of b.covers) {
      if (mine.has(c)) {
        covered.add(c);
        hit = true;
      }
    }
    if (hit) nearest = j;
  }
  if (covered.size === 0 || nearest < 0) return null;
  return { kind: covered.size >= mine.size ? "full" : "partial", by: nearest };
}

function batchCoverageBadge(batches: RunBatch[], idx: number): string | null {
  const info = coverageInfo(batches, idx);
  if (!info) return null;
  if (info.kind === "full") return `已被 #${info.by + 1} 替代`;
  return `部分被覆盖（#${info.by + 1}）`;
}

// ---------- Advanced batch and annotation controls ----------

function RunCollab({
  run,
  prefill,
}: {
  run: Run;
  prefill?: { address: string; batchId: string; nonce: number } | null;
}) {
  const invalidate = useInvalidate();
  const canCollab = run.status === "claimed" || run.status === "running";
  const anns = useQuery({
    queryKey: ["annotations", run.id],
    queryFn: () => api.listAnnotations({ run_id: run.id }),
  });
  const annList: Annotation[] = anns.data?.annotations ?? [];
  const openAnns = annList.filter((a) => a.status === "open");
  const addressedAnns = annList.filter((a) => a.status === "addressed");
  const resolvedAnns = annList.filter((a) => a.status === "resolved");

  // ----- 追加批次表单 -----
  const [bNote, setBNote] = useState("");
  const [bOutputs, setBOutputs] = useState<{ label: string; ref: string }[]>([
    { label: "", ref: "" },
  ]);
  const [bCovers, setBCovers] = useState("");
  const [bResponds, setBResponds] = useState<number[]>([]);
  const [bResponseVersions, setBResponseVersions] = useState<Record<string, number>>({});
  const [bErr, setBErr] = useState("");
  const [bMsg, setBMsg] = useState("");
  const addBatch = useMutation({
    mutationFn: async () =>
      await api.addRunBatch({
        run_id: run.id,
        note: bNote.trim(),
        outputs: bOutputs
          .map((o) => ({ label: o.label.trim(), ref: o.ref.trim() }))
          .filter((o) => o.label || o.ref),
        covers: bCovers
          .split(/[,，、\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        responds_to: bResponds,
        response_versions: bResponseVersions,
      }),
    onSuccess: (r) => {
      setBErr("");
      setBMsg(
        `已追加批次 ${r.batch_id}（本单第 ${r.batch_count} 批）${bResponds.length > 0 ? `，已回应 ${bResponds.length} 条批注` : ""}。`,
      );
      setBNote("");
      setBOutputs([{ label: "", ref: "" }]);
      setBCovers("");
      setBResponds([]);
      setBResponseVersions({});
      invalidate();
    },
    onError: (e) => setBErr(String(e)),
  });
  const bOutputsValid =
    bOutputs.some((o) => o.label.trim() && o.ref.trim()) &&
    bOutputs.every((o) => (o.label.trim() ? !!o.ref.trim() : !o.ref.trim()));

  // ----- 新建批注表单 -----
  const outputLabels = [
    ...new Set([
      ...run.batches.flatMap((b) => b.outputs.map((o) => o.label)),
      ...run.outputs.map((o) => o.label),
    ]),
  ].filter(Boolean);
  const [aBatch, setABatch] = useState("");
  const [aOutput, setAOutput] = useState("");
  const [aAddress, setAAddress] = useState("");
  const [aKind, setAKind] = useState<Annotation["kind"]>("problem");
  const [aText, setAText] = useState("");
  const [aPrompt, setAPrompt] = useState("");
  const [aSkill, setASkill] = useState("");
  const [aErr, setAErr] = useState("");
  const [aMsg, setAMsg] = useState("");
  // 时间线点选预填：把反查到的地址与批次带进表单
  useEffect(() => {
    if (!prefill) return;
    setAAddress(prefill.address);
    if (prefill.batchId) setABatch(prefill.batchId);
    setAMsg(`时间线已预填地址 ${prefill.address}，补上批注内容（可加提示词/着重技能）后提交。`);
  }, [prefill]);
  const caps = useQuery({
    queryKey: ["capabilities"],
    queryFn: () => api.listCapabilities({}),
  });
  const capList: Capability[] = caps.data?.capabilities ?? [];
  const createAnn = useMutation({
    mutationFn: async () =>
      await api.createAnnotation({
        project_id: run.project_id,
        run_id: run.id,
        batch_id: aBatch ? aBatch : null,
        output_label: aOutput,
        address: aAddress.trim(),
        kind: aKind,
        text: aText.trim(),
        prompt: aPrompt,
        skill_id: aSkill,
      }),
    onSuccess: () => {
      setAErr("");
      setAMsg("");
      setAText("");
      setAAddress("");
      setAPrompt("");
      setASkill("");
      invalidate();
    },
    onError: (e) => setAErr(String(e)),
  });
  const setStatus = useMutation({
    mutationFn: async (v: { id: number; action: "resolve" | "reopen"; reqVersion: number }) =>
      await api.setAnnotationStatus({ id: v.id, action: v.action, expected_req_version: v.reqVersion }),
    onSuccess: () => invalidate(),
    onError: (e) => setAErr(String(e)),
  });
  // ----- 修改要求（requestVersion）：改要求 → 版本递增、回 open -----
  const [editAnnId, setEditAnnId] = useState<number | null>(null);
  const [editAnnVersion, setEditAnnVersion] = useState(0);
  const [eText, setEText] = useState("");
  const [ePrompt, setEPrompt] = useState("");
  const [eSkill, setESkill] = useState("");
  const [eErr, setEErr] = useState("");
  const [eMsg, setEMsg] = useState("");
  const updateReq = useMutation({
    mutationFn: async () =>
      await api.updateAnnotationRequirement({
        id: editAnnId ?? 0,
        expected_req_version: editAnnVersion,
        text: eText,
        prompt: ePrompt,
        skill_id: eSkill,
      }),
    onSuccess: (r) => {
      setEErr("");
      setEMsg(`已更新要求到 v${r.req_version}，该批注已回到待处理（open），旧版本的处理/确认不算数。`);
      setEditAnnId(null);
      invalidate();
    },
    onError: (e) => setEErr(String(e)),
  });
  const startEditRequirement = (a: Annotation) => {
    setEditAnnId(a.id);
    setEditAnnVersion(a.req_version);
    setEText(a.text);
    setEPrompt(a.prompt);
    setESkill(a.skill_id);
    setEErr("");
    setEMsg("");
  };

  const groups: { status: Annotation["status"]; list: Annotation[] }[] = [
    { status: "open", list: openAnns },
    { status: "addressed", list: addressedAnns },
    { status: "resolved", list: resolvedAnns },
  ];

  return (
    <div
      className="mt-4 rounded-md border p-3"
      style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold">协同批注 · 分批交付与重渲回路</p>
        {openAnns.filter((a) => a.blocking).length > 0 ? (
          <Badge tone="danger">待处理批注 {openAnns.filter((a) => a.blocking).length}</Badge>
        ) : null}
        {openAnns.filter((a) => !a.blocking).length > 0 ? (
          <Badge>预置强调 {openAnns.filter((a) => !a.blocking).length}（不阻断）</Badge>
        ) : null}
        {addressedAnns.length > 0 ? (
          <Badge tone="accent">已重渲待确认 {addressedAnns.length}</Badge>
        ) : null}
        <Badge>共 {run.batches.length} 批 · {annList.length} 条批注</Badge>
      </div>
      <p className="mt-1 text-xs" style={{ color: "var(--dim)" }}>
        AI 做完一部分就追加一批交付，人立刻对已交付的部分标记/批注；AI
        只按批注追加新批次重渲，不必等整单完成。还有未处理（open）批注时，执行单不能完成。
      </p>
      {eMsg ? (
        <p className="mt-2 text-sm" style={{ color: "var(--ok)" }}>
          {eMsg}
        </p>
      ) : null}
      {eErr && editAnnId === null ? (
        <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
          {eErr}
        </p>
      ) : null}

      {/* 批次时间线 */}
      <p className="mt-3 mb-1 text-sm font-semibold" style={{ color: "var(--dim)" }}>
        批次时间线
      </p>
      {run.batches.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          还没有交付批次。
          {canCollab
            ? "用下方表单追加第一批——做完一部分就交付一批。"
            : "执行单领取后即可分批交付。"}
        </p>
      ) : (
        <ol className="space-y-2">
          {run.batches.map((b, i) => {
            const coverage = batchCoverageBadge(run.batches, i);
            return (
              <li
                key={b.id}
                className="rounded-md border px-3 py-2"
                style={{ borderColor: "var(--border)", background: "var(--surface)" }}
              >
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">
                    #{i + 1} · {b.id}
                  </span>
                  <span style={{ color: "var(--dim)" }}>{fmtDate(b.at)}</span>
                  {coverage ? (
                    <Badge tone={coverage.startsWith("已被") ? "danger" : "accent"}>
                      {coverage}
                    </Badge>
                  ) : null}
                </div>
                {b.note ? (
                  <p className="mt-1 text-sm whitespace-pre-wrap">{b.note}</p>
                ) : null}
                {b.outputs.length > 0 ? (
                  <ul className="mt-1 space-y-0.5">
                    {b.outputs.map((o, j) => (
                      <li key={j} className="font-mono2 text-xs">
                        <OutputReference label={o.label} reference={o.ref} />
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {b.covers.map((c) => (
                    <Chip key={c}>覆盖：{c}</Chip>
                  ))}
                  {b.responds_to.map((id) => (
                    <Chip key={id} accent>
                      回应批注 #{id}
                    </Chip>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {/* 追加批次（分批交付 / 按批注重渲） */}
      {canCollab ? (
        <div
          className="mt-3 rounded-md border p-3"
          style={{ borderColor: "var(--border)", background: "var(--surface)" }}
        >
          <p className="text-sm font-semibold">追加批次（AI 分批交付 / 按批注重渲）</p>
          <div className="mt-2 grid gap-3">
            <Field label="批次说明 note（可选）" hint="如：按批注 #3 重渲 seg1">
              <TextInput
                aria-label={`执行单${run.id}批次说明`}
                value={bNote}
                onChange={(e) => setBNote(e.target.value)}
              />
            </Field>
            <div>
              <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
                批次产物 outputs（至少一项：名称 + 引用/路径）
              </span>
              <div className="space-y-2">
                {bOutputs.map((o, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <div className="min-w-36 flex-1">
                      <TextInput
                        aria-label={`执行单${run.id}批次产物${i + 1}名称`}
                        placeholder="如 seg1 v2"
                        value={o.label}
                        onChange={(e) =>
                          setBOutputs((rows) =>
                            rows.map((x, j) =>
                              j === i ? { ...x, label: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="min-w-52 flex-[2]">
                      <TextInput
                        aria-label={`执行单${run.id}批次产物${i + 1}引用`}
                        placeholder="如 deliverables/seg1-v2.mp4"
                        value={o.ref}
                        onChange={(e) =>
                          setBOutputs((rows) =>
                            rows.map((x, j) =>
                              j === i ? { ...x, ref: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </div>
                    <GhostButton
                      danger
                      ariaLabel={`删除执行单${run.id}批次产物${i + 1}`}
                      onClick={() =>
                        setBOutputs((rows) => rows.filter((_, j) => j !== i))
                      }
                    >
                      删除
                    </GhostButton>
                  </div>
                ))}
                <GhostButton
                  onClick={() => setBOutputs((rows) => [...rows, { label: "", ref: "" }])}
                >
                  ＋ 加一项产物
                </GhostButton>
              </div>
            </div>
            <Field
              label="覆盖地址 covers（可选）"
              hint="逗号分隔，如 seg1, seg2 或 hook.lineIn；后续批次覆盖同一地址时，旧批次会标「已被替代/部分被覆盖」"
            >
              <TextInput
                aria-label={`执行单${run.id}批次覆盖地址`}
                placeholder="seg1, seg2"
                value={bCovers}
                onChange={(e) => setBCovers(e.target.value)}
              />
            </Field>
            {openAnns.length > 0 ? (
              <div>
                <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
                  回应批注 respondsTo（勾选后这些批注自动转为「已重渲 · 待确认」）
                </span>
                <ul className="space-y-1">
                  {openAnns.map((a) => (
                    <li key={a.id}>
                      <label className="flex min-h-9 items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          aria-label={`批次回应批注${a.id}`}
                          checked={bResponds.includes(a.id)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setBResponds((rows) =>
                              checked
                                ? [...rows, a.id]
                                : rows.filter((x) => x !== a.id),
                            );
                            setBResponseVersions((versions) => { const next = { ...versions }; if (checked) next[String(a.id)] = a.req_version; else delete next[String(a.id)]; return next; });
                          }}
                        />
                        <span>
                          #{a.id} [{ANNOTATION_KIND_LABEL[a.kind]}]
                          {a.req_version >= 2 ? `（要求 v${a.req_version}）` : ""} {a.text}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div>
              <PrimaryButton
                disabled={!bOutputsValid || addBatch.isPending}
                onClick={() => addBatch.mutate()}
              >
                追加这一批
              </PrimaryButton>
            </div>
            {bMsg ? (
              <p className="text-sm" style={{ color: "var(--ok)" }}>
                {bMsg}
              </p>
            ) : null}
            {bErr ? (
              <p className="text-sm" style={{ color: "var(--danger)" }}>
                {bErr}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* 批注区：按状态分组 */}
      <p className="mt-4 mb-1 text-sm font-semibold" style={{ color: "var(--dim)" }}>
        批注区
      </p>
      {anns.isPending ? (
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          加载批注中…
        </p>
      ) : annList.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          还没有批注。{canCollab ? "对已交付的批次有意见就直接在下方写一条，不用等整单做完。" : ""}
        </p>
      ) : (
        <div className="space-y-3">
          {groups.map((g) =>
            g.list.length > 0 ? (
              <div key={g.status}>
                <p className="mb-1 text-xs font-semibold" style={{ color: "var(--dim)" }}>
                  {ANNOTATION_STATUS_LABEL[g.status]}（{g.list.length}）
                </p>
                <ul className="space-y-2">
                  {g.list.map((a) => (
                    <li
                      key={a.id}
                      className="rounded-md border px-3 py-2"
                      style={{ borderColor: "var(--border)", background: "var(--surface)" }}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={
                            a.kind === "problem"
                              ? "danger"
                              : a.kind === "change"
                                ? "accent"
                                : "ok"
                          }
                        >
                          {ANNOTATION_KIND_LABEL[a.kind]}
                        </Badge>
                        {a.origin === "preset" ? (
                          <Badge tone={a.prompt ? "danger" : "dim"}>
                            {a.prompt ? "预置 · 指令" : "预置 · 强调"}
                            {a.source_mark ? `（标记 ${a.source_mark}）` : ""}
                          </Badge>
                        ) : null}
                        {a.status === "open" && !a.blocking ? (
                          <Badge>不阻断完成</Badge>
                        ) : null}
                        {a.req_version >= 2 ? (
                          <Badge tone="accent">要求 v{a.req_version}</Badge>
                        ) : null}
                        {a.handled_req_version < a.req_version &&
                        a.status !== "open" ? (
                          <Badge tone="danger">
                            已处理 v{a.handled_req_version} · 已过期
                          </Badge>
                        ) : null}
                        <span className="text-xs" style={{ color: "var(--dim)" }}>
                          #{a.id} · {fmtDate(a.created_at)}
                          {a.batch_id ? ` · 批次 ${a.batch_id}` : ""}
                          {a.output_label ? ` · 产物 ${a.output_label}` : ""}
                          {a.address ? ` · 地址 ${a.address}` : ""}
                        </span>
                      </div>
                      <p className="mt-1 text-sm whitespace-pre-wrap">{a.text}</p>
                      {a.prompt ? (
                        <div
                          className="mt-2 rounded-md border px-2.5 py-2"
                          style={{ borderColor: "var(--accent-dim)", background: "var(--surface2)" }}
                        >
                          <p className="text-xs font-semibold" style={{ color: "var(--accent)" }}>
                            ◆ 提示词 prompt（重渲指令）
                          </p>
                          <p className="mt-0.5 text-sm whitespace-pre-wrap">{a.prompt}</p>
                        </div>
                      ) : null}
                      {a.skill_id ? (
                        <p className="mt-2">
                          <Badge tone="accent">
                            着重技能：{a.skill_name ?? a.skill_id}（{a.skill_id}）
                          </Badge>
                        </p>
                      ) : null}
                      <p className="font-mono2 mt-1 text-xs" style={{ color: "var(--dim)" }}>
                        {a.addressed_at ? `重渲回应 ${fmtDate(a.addressed_at)}` : ""}
                        {a.resolved_at ? ` · 确认解决 ${fmtDate(a.resolved_at)}` : ""}
                      </p>
                      {a.status === "addressed" ? (
                        <div className="mt-2">
                          <GhostButton
                            ariaLabel={`确认批注${a.id}已解决`}
                            onClick={() => setStatus.mutate({ id: a.id, action: "resolve", reqVersion: a.req_version })}
                          >
                            确认已解决
                          </GhostButton>
                        </div>
                      ) : null}
                      {a.status === "resolved" ? (
                        <div className="mt-2">
                          <GhostButton
                            danger
                            ariaLabel={`重新打开批注${a.id}`}
                            onClick={() => setStatus.mutate({ id: a.id, action: "reopen", reqVersion: a.req_version })}
                          >
                            重新打开（没修好）
                          </GhostButton>
                        </div>
                      ) : null}
                      {canCollab ? (
                        <div className="mt-2">
                          <GhostButton
                            ariaLabel={`修改批注${a.id}要求`}
                            onClick={() =>
                              editAnnId === a.id
                                ? setEditAnnId(null)
                                : startEditRequirement(a)
                            }
                          >
                            {editAnnId === a.id ? "取消修改要求" : "修改要求"}
                          </GhostButton>
                        </div>
                      ) : null}
                      {canCollab && editAnnId === a.id ? (
                        <div
                          className="mt-2 rounded-md border p-3"
                          style={{
                            borderColor: "var(--accent-dim)",
                            background: "var(--surface2)",
                          }}
                        >
                          <p className="text-sm font-semibold">
                            修改要求（当前 v{a.req_version} → v{a.req_version + 1}）
                          </p>
                          <p className="mt-1 text-xs" style={{ color: "var(--dim)" }}>
                            改动 text / prompt / 技能任一项并提交后，版本号递增、批注回到待处理，旧版本的处理与确认不算数；三项都不变会被拒绝。
                          </p>
                          <div className="mt-2 grid gap-3">
                            <Field label="批注内容 text">
                              <TextArea
                                aria-label={`批注${a.id}修改要求内容`}
                                rows={2}
                                value={eText}
                                onChange={(e) => setEText(e.target.value)}
                              />
                            </Field>
                            <Field label="提示词 prompt（可选）">
                              <TextArea
                                aria-label={`批注${a.id}修改要求提示词`}
                                rows={3}
                                value={ePrompt}
                                onChange={(e) => setEPrompt(e.target.value)}
                              />
                            </Field>
                            <Field label="着重技能 skill（可选）">
                              <Select
                                aria-label={`批注${a.id}修改要求着重技能`}
                                value={eSkill}
                                onChange={(e) => setESkill(e.target.value)}
                              >
                                <option value="">不指定技能</option>
                                {capList.map((c) => (
                                  <option key={c.slug} value={c.slug}>
                                    {c.name}（{c.slug}）
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <div className="flex flex-wrap gap-2">
                              <PrimaryButton
                                disabled={updateReq.isPending}
                                onClick={() => updateReq.mutate()}
                              >
                                提交新要求（v{a.req_version + 1}）
                              </PrimaryButton>
                            </div>
                            {eErr ? (
                              <p className="text-sm" style={{ color: "var(--danger)" }}>
                                {eErr}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null,
          )}
        </div>
      )}

      {/* 新建批注 */}
      {canCollab ? (
        <div
          className="mt-3 rounded-md border p-3"
          style={{ borderColor: "var(--border)", background: "var(--surface)" }}
        >
          <p className="text-sm font-semibold">新建批注（对已交付部分即时标记）</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Field label="所在批次（可选）">
              <Select
                aria-label={`执行单${run.id}批注所在批次`}
                value={aBatch}
                onChange={(e) => setABatch(e.target.value)}
              >
                <option value="">不指定批次（针对整单）</option>
                {run.batches.map((b, i) => (
                  <option key={b.id} value={b.id}>
                    #{i + 1} · {b.id}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="针对产物（可选）" hint="从本单各批次产物里选">
              <Select
                aria-label={`执行单${run.id}批注针对产物`}
                value={aOutput}
                onChange={(e) => setAOutput(e.target.value)}
              >
                <option value="">不指定产物</option>
                {outputLabels.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="时刻地址 address（可选）" hint="如 hook.lineIn+6">
              <TextInput
                aria-label={`执行单${run.id}批注时刻地址`}
                value={aAddress}
                onChange={(e) => setAAddress(e.target.value)}
              />
            </Field>
            <Field label="类型 kind">
              <Select
                aria-label={`执行单${run.id}批注类型`}
                value={aKind}
                onChange={(e) => setAKind(e.target.value as Annotation["kind"])}
              >
                <option value="problem">问题 problem</option>
                <option value="change">修改 change</option>
                <option value="keep">保留 keep</option>
              </Select>
            </Field>
          </div>
          <div className="mt-3">
            <Field label="批注内容 text（必填）">
              <TextArea
                aria-label={`执行单${run.id}批注内容`}
                rows={2}
                value={aText}
                onChange={(e) => setAText(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field
              label="提示词 prompt（可选）"
              hint="像插入特效一样给这一帧加重渲指令；带 prompt 的批注在时间线上画 ◆ 标记"
            >
              <TextArea
                aria-label={`执行单${run.id}批注提示词`}
                rows={3}
                placeholder="如：光流改成金色细线，速度放慢一半"
                value={aPrompt}
                onChange={(e) => setAPrompt(e.target.value)}
              />
            </Field>
            <Field
              label="着重技能 skill（可选）"
              hint="从能力中心选一条；带技能的批注在时间线上画能力名标签"
            >
              <Select
                aria-label={`执行单${run.id}批注着重技能`}
                value={aSkill}
                onChange={(e) => setASkill(e.target.value)}
              >
                <option value="">不指定技能</option>
                {capList.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}（{c.slug}）
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {aMsg ? (
            <p className="mt-2 text-sm" style={{ color: "var(--accent)" }}>
              {aMsg}
            </p>
          ) : null}
          <div className="mt-3">
            <PrimaryButton
              disabled={!aText.trim() || createAnn.isPending}
              onClick={() => createAnn.mutate()}
            >
              提交批注
            </PrimaryButton>
          </div>
          {aErr ? (
            <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
              {aErr}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="mt-3 text-xs" style={{ color: "var(--dim)" }}>
          {run.status === "pending"
            ? "执行单领取后即可批注已交付的批次。"
            : "本执行单已终结，批注只读为历史；新一轮请开新执行单继续协同。"}
        </p>
      )}
    </div>
  );
}

function RunCard({ run, onTool, visible = true }: { run: Run; onTool?: (tool: StudioTool, projectId: number) => void; visible?: boolean }) {
  const invalidate = useInvalidate();
  const [showJson, setShowJson] = useState(false);
  const [err, setErr] = useState("");
  const [claimedBy, setClaimedBy] = useState("");
  const [summary, setSummary] = useState("");
  const [outputs, setOutputs] = useState<{ label: string; ref: string }[]>([
    { label: "", ref: "" },
  ]);
  const [checkRows, setCheckRows] = useState<Record<string, CheckRowForm>>(
    () =>
      Object.fromEntries(
        run.checks.map((c) => [c, { result: "pass" as const, note: "" }]),
      ),
  );
  const [failureReason, setFailureReason] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const onErr = (e: unknown) => setErr(String(e));
  const claim = useMutation({
    mutationFn: async () =>
      await api.claimRun({ id: run.id, claimed_by: claimedBy.trim() }),
    onSuccess: () => {
      setErr("");
      invalidate();
    },
    onError: onErr,
  });
  const start = useMutation({
    mutationFn: async () => await api.startRun({ id: run.id }),
    onSuccess: () => {
      setErr("");
      invalidate();
    },
    onError: onErr,
  });
  const complete = useMutation({
    mutationFn: async () =>
      await api.completeRun({
        id: run.id,
        summary: summary.trim(),
        outputs: outputs
          .map((o) => ({ label: o.label.trim(), ref: o.ref.trim() }))
          .filter((o) => o.label && o.ref),
        check_results: run.checks.map((c) => ({
          check: c,
          result: checkRows[c]?.result ?? "pass",
          note: checkRows[c]?.note ?? "",
        })),
      }),
    onSuccess: () => {
      setErr("");
      invalidate();
    },
    onError: onErr,
  });
  const fail = useMutation({
    mutationFn: async () =>
      await api.failRun({ id: run.id, failure_reason: failureReason.trim() }),
    onSuccess: () => {
      setErr("");
      invalidate();
    },
    onError: onErr,
  });
  const del = useMutation({
    mutationFn: async () => await api.deleteRun({ id: run.id }),
    onSuccess: () => invalidate(),
    onError: onErr,
  });

  const busy =
    claim.isPending || start.isPending || complete.isPending || fail.isPending;
  const outputsValid =
    outputs.some((o) => o.label.trim() && o.ref.trim()) &&
    outputs.every((o) => (o.label.trim() ? !!o.ref.trim() : !o.ref.trim()));

  return (
    <div
      id={`run-card-${run.id}`}
      className="run-editor-card rounded-lg border p-4"
      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    >
      <details className="run-editor-facts"><summary>执行信息 · {run.scene_count} 个镜头 · {run.batches.length} 批交付</summary>
      <div className="run-editor-title flex flex-wrap items-center gap-2">
        <p className="font-display min-w-0 text-lg font-bold">{run.title}</p>
        <RunStatusBadge status={run.status} />
        <Badge>{run.project_name}</Badge>
        {run.blocking_annotation_count > 0 ? (
          <Badge tone="danger">未处理批注 {run.blocking_annotation_count}</Badge>
        ) : null}
        <span className="text-xs" style={{ color: "var(--dim)" }}>
          建于 {fmtDate(run.created_at)}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <Chip accent>快照：{run.scene_count} 个场景</Chip>
        {run.drift === "drifted" ? (
          <Badge tone="danger">已漂移 · 规划已变更</Badge>
        ) : run.drift === "same" ? (
          <Chip>与当前规划一致</Chip>
        ) : null}
        <Chip>设计系统：{run.design_system_name ?? "未选"}</Chip>
        <Chip>checks {run.checks.length} 条</Chip>
        <Chip>交付批次 {run.batches.length} 批</Chip>
        {run.claimed_by ? <Chip>领取：{run.claimed_by}</Chip> : null}
      </div>

      <p className="font-mono2 mt-2 text-xs" style={{ color: "var(--dim)" }}>
        {run.claimed_at ? `领取 ${fmtDate(run.claimed_at)}` : ""}
        {run.started_at ? ` · 开始 ${fmtDate(run.started_at)}` : ""}
        {run.finished_at ? ` · 结束 ${fmtDate(run.finished_at)}` : ""}
      </p>
      </details>

      {run.status === "done" ? (
        <div className="mt-3 space-y-2 text-sm">
          <p>
            <span className="font-semibold" style={{ color: "var(--dim)" }}>
              执行摘要：
            </span>
            <span className="whitespace-pre-wrap">{run.summary}</span>
          </p>
          {run.outputs.length > 0 ? (
            <div>
              <p className="font-semibold" style={{ color: "var(--dim)" }}>
                产物
              </p>
              <ul className="mt-1 space-y-1">
                {run.outputs.map((o, i) => (
                  <li key={i} className="font-mono2 text-xs">
                    <OutputReference label={o.label} reference={o.ref} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {run.check_results.length > 0 ? (
            <div>
              <p className="font-semibold" style={{ color: "var(--dim)" }}>
                验收结果（{run.check_results.filter((c) => c.result === "pass").length}/
                {run.check_results.length} 通过）
              </p>
              <ul className="mt-1 space-y-1">
                {run.check_results.map((c, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-2 text-sm">
                    <Badge tone={c.result === "pass" ? "ok" : "danger"}>
                      {c.result === "pass" ? "✓ 通过" : "✗ 未通过"}
                    </Badge>
                    <span className="min-w-0">{c.check}</span>
                    {c.note ? (
                      <span style={{ color: "var(--dim)" }}>（{c.note}）</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {run.status === "failed" ? (
        <p className="mt-3 text-sm">
          <span className="font-semibold" style={{ color: "var(--danger)" }}>
            失败原因：
          </span>
          <span className="whitespace-pre-wrap">{run.failure_reason}</span>
        </p>
      ) : null}

      {run.status === "pending" && run.batches.length === 0 ? <details className="mt-4 rounded-md border p-3" style={{borderColor:"var(--border)"}}><summary className="cursor-pointer text-sm">审片与批注（尚未交付媒体）</summary><ReviewWorkspace run={run} visible={visible} onTool={tool => onTool?.(tool, run.project_id)} /></details> : <ReviewWorkspace run={run} visible={visible} onTool={tool => onTool?.(tool, run.project_id)} />}
      <details className="mt-4 rounded-md border p-3" style={{ borderColor: "var(--border)" }}>
        <summary className="cursor-pointer text-sm" style={{ color: "var(--dim)" }}>批次交付与高级管理</summary>
        <RunCollab run={run} />
      </details>

      {run.status === "running" && run.blocking_annotation_count > 0 ? (
        <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>
          还有 {run.blocking_annotation_count}{" "}
          条未处理批注（阻断型）：先在上方追加重渲批次回应它们，否则「完成并回写收据」会被服务端拒绝。
          {run.open_annotation_count > run.blocking_annotation_count
            ? `（另有 ${run.open_annotation_count - run.blocking_annotation_count} 条预置强调型批注不阻断完成）`
            : ""}
        </p>
      ) : null}

      {/* 状态推进区：不许跳步、不许回退，服务端同样校验 */}
      {run.status === "pending" ? (
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <div className="min-w-52 flex-1">
            <Field label="领取方 claimedBy（必填）" hint="如 Codex / 某位协作者 / 外部工具名">
              <TextInput
                aria-label={`执行单${run.id}领取方`}
                value={claimedBy}
                onChange={(e) => setClaimedBy(e.target.value)}
              />
            </Field>
          </div>
          <PrimaryButton
            disabled={!claimedBy.trim() || busy}
            onClick={() => claim.mutate()}
          >
            领取
          </PrimaryButton>
        </div>
      ) : null}

      {run.status === "claimed" ? (
        <div className="mt-4">
          <PrimaryButton disabled={busy} onClick={() => start.mutate()}>
            开始执行
          </PrimaryButton>
        </div>
      ) : null}

      {run.status === "running" ? (
        <details className="mt-4 rounded-md border p-3" style={{borderColor:"var(--border)"}}><summary className="cursor-pointer text-sm" style={{color:"var(--dim)"}}>执行验收与结单（{run.checks.length} 项检查）</summary>
        <div
          className="mt-4 rounded-md border p-3"
          style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
        >
          <p className="text-sm font-semibold">回写收据（完成时填写）</p>
          <div className="mt-3 grid gap-3">
            <Field label="执行摘要 summary（必填）">
              <TextArea
                aria-label={`执行单${run.id}执行摘要`}
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </Field>
            <div>
              <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
                产物 outputs（至少一项：名称 + 引用/路径）
              </span>
              <div className="space-y-2">
                {outputs.map((o, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <div className="min-w-36 flex-1">
                      <TextInput
                        aria-label={`执行单${run.id}产物${i + 1}名称`}
                        placeholder="如 成片 v1"
                        value={o.label}
                        onChange={(e) =>
                          setOutputs((rows) =>
                            rows.map((x, j) =>
                              j === i ? { ...x, label: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="min-w-52 flex-[2]">
                      <TextInput
                        aria-label={`执行单${run.id}产物${i + 1}引用`}
                        placeholder="如 deliverables/film-v1.mp4"
                        value={o.ref}
                        onChange={(e) =>
                          setOutputs((rows) =>
                            rows.map((x, j) =>
                              j === i ? { ...x, ref: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </div>
                    <GhostButton
                      danger
                      ariaLabel={`删除执行单${run.id}产物${i + 1}`}
                      onClick={() =>
                        setOutputs((rows) => rows.filter((_, j) => j !== i))
                      }
                    >
                      删除
                    </GhostButton>
                  </div>
                ))}
                <GhostButton
                  onClick={() =>
                    setOutputs((rows) => [...rows, { label: "", ref: "" }])
                  }
                >
                  ＋ 加一项产物
                </GhostButton>
              </div>
            </div>
            <div>
              <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
                验收结果 checkResults（须逐项覆盖快照全部 {run.checks.length} 条 checks，缺项会被服务端拒绝）
              </span>
              {run.checks.length === 0 ? (
                <p className="text-sm" style={{ color: "var(--dim)" }}>
                  这张执行单的快照里没有 checks，可直接完成。
                </p>
              ) : (
                <ul className="space-y-2">
                  {run.checks.map((c) => (
                    <li key={c} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 text-sm">{c}</span>
                      <div className="w-28 shrink-0">
                        <Select
                          aria-label={`验收项结果：${c}`}
                          value={checkRows[c]?.result ?? "pass"}
                          onChange={(e) =>
                            setCheckRows((rows) => ({
                              ...rows,
                              [c]: {
                                result: e.target.value as "pass" | "fail",
                                note: rows[c]?.note ?? "",
                              },
                            }))
                          }
                        >
                          <option value="pass">✓ 通过</option>
                          <option value="fail">✗ 未通过</option>
                        </Select>
                      </div>
                      <div className="min-w-40 flex-1">
                        <TextInput
                          aria-label={`验收项备注：${c}`}
                          placeholder="备注（可选）"
                          value={checkRows[c]?.note ?? ""}
                          onChange={(e) =>
                            setCheckRows((rows) => ({
                              ...rows,
                              [c]: {
                                result: rows[c]?.result ?? "pass",
                                note: e.target.value,
                              },
                            }))
                          }
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <PrimaryButton
              disabled={!summary.trim() || !outputsValid || busy}
              onClick={() => complete.mutate()}
            >
              完成并回写收据
            </PrimaryButton>
          </div>
          <div
            className="mt-4 border-t pt-3"
            style={{ borderColor: "var(--border)" }}
          >
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-52 flex-1">
                <Field label="或标记失败：失败原因（必填）">
                  <TextInput
                    aria-label={`执行单${run.id}失败原因`}
                    value={failureReason}
                    onChange={(e) => setFailureReason(e.target.value)}
                  />
                </Field>
              </div>
              <GhostButton danger onClick={() => failureReason.trim() && fail.mutate()}>
                标记失败
              </GhostButton>
            </div>
          </div>
        </div>
        </details>
      ) : null}

      {err ? (
        <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>
          {err}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <GhostButton onClick={() => setShowJson(!showJson)}>
          {showJson ? "收起任务包快照" : "查看任务包快照 JSON"}
        </GhostButton>
        {confirmDelete ? (
          <>
            <GhostButton danger onClick={() => del.mutate()}>
              确认删除执行单
            </GhostButton>
            <GhostButton onClick={() => setConfirmDelete(false)}>
              取消
            </GhostButton>
          </>
        ) : (
          <GhostButton danger onClick={() => setConfirmDelete(true)}>
            删除
          </GhostButton>
        )}
      </div>
      {showJson ? (
        <pre
          className="font-mono2 mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded-md p-3 text-xs"
          style={{ background: "var(--surface2)" }}
        >
          {(() => {
            try {
              return JSON.stringify(JSON.parse(run.task_pack_json), null, 2);
            } catch {
              return run.task_pack_json;
            }
          })()}
        </pre>
      ) : null}
    </div>
  );
}

function RunsModule({
  focus, embedded = false, onTool, runId, onSelectRun, visible = true,
}: {
  focus?: { runId: number; nonce: number } | null; embedded?: boolean;
  onTool?: (tool: StudioTool, projectId: number) => void;
  runId: number | null; onSelectRun: (id: number | null, replace?: boolean) => void; visible?: boolean;
}) {
  const invalidate = useInvalidate();
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  const projectList: Project[] = projects.data?.projects ?? [];
  const [projectFilter, setProjectFilter] = useState<number | "all">("all");
  const [statusFilter, setStatusFilter] = useState<RunStatus | "all">("all");
  const runs = useQuery({
    queryKey: ["runs", projectFilter, statusFilter],
    queryFn: () =>
      api.listRuns({
        ...(projectFilter !== "all" ? { project_id: projectFilter } : {}),
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      }),
    enabled: visible,
  });
  const runList: Run[] = runs.data?.runs ?? [];
  const activeRun = runId ? runList.find(run => run.id === runId) : runList.find(run=>run.purpose==="production") ?? runList[0];
  useEffect(() => { if (focus) { setProjectFilter("all"); setStatusFilter("all"); } }, [focus]);
  useEffect(() => { if (visible && !runs.isPending && !runId && activeRun) onSelectRun(activeRun.id, true); }, [visible, runs.isPending, runId, activeRun?.id, onSelectRun]);

  // ----- 时刻验证收据 -----
  const [rcProjectId, setRcProjectId] = useState<number>(0);
  useEffect(() => {
    if (rcProjectId === 0 && projectList.length > 0) {
      setRcProjectId(projectList[0]?.id ?? 0);
    }
  }, [projectList, rcProjectId]);
  const addrBook = useQuery({
    queryKey: ["addresses", rcProjectId],
    queryFn: () => api.listProjectAddresses({ project_id: rcProjectId }),
    enabled: rcProjectId > 0,
  });
  const momentOptions: string[] = addrBook.data?.moments ?? [];
  const receipts = useQuery({
    queryKey: ["receipts", rcProjectId],
    queryFn: () =>
      api.listReceipts(rcProjectId > 0 ? { project_id: rcProjectId } : {}),
  });
  const receiptList: Receipt[] = receipts.data?.receipts ?? [];
  const rcRecipes = useQuery({
    queryKey: ["recipes3d", rcProjectId],
    queryFn: () => api.listRecipes3d({ project_id: rcProjectId }),
    enabled: rcProjectId > 0,
  });
  const rcRecipeList: Recipe3d[] = rcRecipes.data?.recipes ?? [];
  const [rcRecipeId, setRcRecipeId] = useState<number | "">("");
  const [rcMoment, setRcMoment] = useState("");
  const [rcBy, setRcBy] = useState<Receipt["executed_by"]>("ai");
  const [rcNote, setRcNote] = useState("");
  const [rcVerified, setRcVerified] =
    useState<Receipt["verified"]>("unverified");
  const [rcErr, setRcErr] = useState("");
  const addReceipt = useMutation({
    mutationFn: async () =>
      await api.addReceipt({
        project_id: rcProjectId,
        moment: rcMoment.trim(),
        executed_by: rcBy,
        note: rcNote.trim(),
        verified: rcVerified,
        recipe_id: rcRecipeId === "" ? null : rcRecipeId,
      }),
    onSuccess: () => {
      setRcMoment("");
      setRcNote("");
      setRcRecipeId("");
      setRcErr("");
      invalidate();
    },
    onError: (e) => setRcErr(String(e)),
  });
  const delReceipt = useMutation({
    mutationFn: async (id: number) => await api.deleteReceipt({ id }),
    onSuccess: () => invalidate(),
  });

  return (
    <div className="runs-module">
      {!embedded ? <SectionTitle>执行与审片</SectionTitle> : null}
      <p className="runs-intro mb-5 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        先查看交付画面，在具体帧或画面位置留下批注。新批次回应后可并排对照、继续跟进并确认结果。执行验收和结单操作收在各单的高级区。
      </p>

      <div className="runs-selector-row mb-5 grid gap-3 sm:grid-cols-2">
        <Field label="当前执行单"><Select aria-label="当前审片执行单" value={activeRun?.id ?? ""} onChange={event => onSelectRun(Number(event.target.value))}>{!activeRun ? <option value="">选择执行单</option> : null}{runList.map(run => <option key={run.id} value={run.id}>{run.title}</option>)}</Select></Field>
        <Field label="按项目筛选">
          <Select
            aria-label="执行单按项目筛选"
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(
                e.target.value === "all" ? "all" : Number(e.target.value),
              ); onSelectRun(null, true);
            }}
          >
            <option value="all">全部项目</option>
            {projectList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="按状态筛选">
          <Select
            aria-label="执行单按状态筛选"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value as RunStatus | "all"); onSelectRun(null, true); }}
          >
            <option value="all">全部状态</option>
            {(Object.keys(RUN_STATUS_LABEL) as RunStatus[]).map((s) => (
              <option key={s} value={s}>
                {RUN_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {focus && runList.some((r) => r.id === focus.runId) ? (
        <p className="runs-focus-note mb-3 text-sm" style={{ color: "var(--accent)" }}>
          已定位到建议指向的执行单 #{focus.runId}（见下方卡片的协同批注区）。
        </p>
      ) : null}

      {runs.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : runList.length === 0 ? (
        <EmptyNote>
          还没有执行单。去「视觉规划」选一个项目，点「生成执行单」，它的任务包快照会出现在这里等待领取。
        </EmptyNote>
      ) : (
        <div className="space-y-3">
          {activeRun ? <RunCard key={activeRun.id} run={activeRun} visible={visible} onTool={onTool} /> : <EmptyNote>执行单 #{runId} 不存在或已被筛选隐藏。<button type="button" className="app-button" onClick={() => onSelectRun(null, true)}>查看当前列表</button></EmptyNote>}
        </div>
      )}

      <details className="runs-receipts"><summary>时刻验证收据与执行证据</summary>
      <p className="mb-4 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        记录某个场景时刻（如 hook.lineSettled）被实际执行过一条：谁执行的、做了什么、验证过没有。
        这些收据会汇总进该项目之后生成的任务包 receipts 段，任务包从此是「计划 + 已执行证据」。
      </p>

      <div
        className="mb-5 rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="所属项目">
            <Select
              aria-label="收据所属项目"
              value={rcProjectId}
              onChange={(e) => {
                setRcProjectId(Number(e.target.value));
                setRcRecipeId("");
              }}
            >
              {projectList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="关联三维配方（可选）" hint="该项目的三维配方，可不关联">
            <Select
              aria-label="收据关联三维配方"
              value={rcRecipeId}
              onChange={(e) =>
                setRcRecipeId(
                  e.target.value === "" ? "" : Number(e.target.value),
                )
              }
            >
              <option value="">— 不关联配方 —</option>
              {rcRecipeList.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="场景时刻（必填）" hint="可下拉选取该项目的时刻标记，也可手填">
            <TextInput
              aria-label="收据场景时刻"
              placeholder="如 hook.lineSettled"
              value={rcMoment}
              onChange={(e) => setRcMoment(e.target.value)}
            />
            <div className="mt-2">
              <Select
                aria-label="从时刻标记中选取"
                value=""
                onChange={(e) => {
                  if (e.target.value) setRcMoment(e.target.value);
                }}
              >
                <option value="">— 从时刻标记中选取 —</option>
                {momentOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </div>
          </Field>
          <Field label="执行方">
            <Select
              aria-label="收据执行方"
              value={rcBy}
              onChange={(e) => setRcBy(e.target.value as Receipt["executed_by"])}
            >
              <option value="ai">AI 执行</option>
              <option value="human">人工执行</option>
              <option value="tool">其他工具</option>
            </Select>
          </Field>
          <Field label="验证状态">
            <Select
              aria-label="收据验证状态"
              value={rcVerified}
              onChange={(e) =>
                setRcVerified(e.target.value as Receipt["verified"])
              }
            >
              <option value="passed">✓ 验证通过</option>
              <option value="failed">✗ 验证未通过</option>
              <option value="unverified">未验证</option>
            </Select>
          </Field>
        </div>
        <div className="mt-3">
          <Field label="说明">
            <TextArea
              aria-label="收据说明"
              rows={2}
              placeholder="如：按任务包渲染了该时刻的检查帧，与规划一致"
              value={rcNote}
              onChange={(e) => setRcNote(e.target.value)}
            />
          </Field>
        </div>
        {rcErr ? (
          <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>
            {rcErr}
          </p>
        ) : null}
        <div className="mt-3">
          <PrimaryButton
            disabled={rcProjectId === 0 || !rcMoment.trim() || addReceipt.isPending}
            onClick={() => addReceipt.mutate()}
          >
            登记收据
          </PrimaryButton>
        </div>
      </div>

      {receipts.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : receiptList.length === 0 ? (
        <EmptyNote>这个项目还没有时刻验证收据。</EmptyNote>
      ) : (
        <div className="space-y-2">
          {receiptList.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center gap-2 rounded-lg border px-4 py-3"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              <span className="font-mono2 font-bold" style={{ color: "var(--accent)" }}>
                {r.moment}
              </span>
              <Badge
                tone={
                  r.verified === "passed"
                    ? "ok"
                    : r.verified === "failed"
                      ? "danger"
                      : "dim"
                }
              >
                {RECEIPT_VERIFIED_LABEL[r.verified]}
              </Badge>
              {r.drift ? <Badge tone="danger">漂移 · 证据基于旧版配方</Badge> : null}
              <Badge>{r.executor_text || RECEIPT_BY_LABEL[r.executed_by]}</Badge>
              <Badge>{r.project_name}</Badge>
              {r.recipe_title ? (
                <Badge tone="accent">配方：{r.recipe_title}</Badge>
              ) : null}
              {r.note ? <span className="min-w-0 text-sm">{r.note}</span> : null}
              {r.tool_chain ? (
                <span className="font-mono2 min-w-0 text-xs" style={{ color: "var(--dim)" }}>
                  工具链：{r.tool_chain}
                </span>
              ) : null}
              {r.outputs.length > 0 ? (
                <span className="font-mono2 w-full text-xs" style={{ color: "var(--dim)" }}>
                  产物：{r.outputs.map((o) => `${o.label} → ${o.ref}`).join("；")}
                </span>
              ) : null}
              <span className="text-xs" style={{ color: "var(--dim)" }}>
                {fmtDate(r.created_at)}
              </span>
              <span className="ml-auto">
                <GhostButton danger onClick={() => delReceipt.mutate(r.id)}>
                  删除
                </GhostButton>
              </span>
            </div>
          ))}
        </div>
      )}
      </details>
    </div>
  );
}

// ---------- 模块 4：能力中心（统一注册表） ----------

type CapFormState = {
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

const emptyCapForm: CapFormState = {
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

function CapabilitiesModule({ openResources = false }: { openResources?: boolean }) {
  const [view, setView] = useState<"registry" | "diagnostics" | "openmotion">(openResources ? "openmotion" : "registry");
  useEffect(() => { if (openResources) setView("openmotion"); }, [openResources]);
  return <div className="min-w-0">
    <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="能力中心视图">
      {([{ key: "registry", label: "能力登记" }, { key: "diagnostics", label: "贡献诊断" }, { key: "openmotion", label: "设计资料库" }] as const).map(item => (
        <button key={item.key} type="button" className={view === item.key ? "app-button is-primary" : "app-button"}
          aria-pressed={view === item.key} onClick={() => setView(item.key)}>{item.label}</button>
      ))}
    </div>
    <div hidden={view !== "registry"}><CapabilityRegistry /></div>
    {view === "diagnostics" ? <LciDiagnostics /> : null}
    {view === "openmotion" ? <Suspense fallback={<p role="status">正在打开资源库…</p>}>
      <OpenMotionLibrary />
    </Suspense> : null}
  </div>;
}

function CapabilityRegistry() {
  const invalidate = useInvalidate();
  const [query, setQuery] = useState("");
  const list = useQuery({
    queryKey: ["capabilities", query],
    queryFn: () => api.listCapabilities({ query }),
  });
  const caps: Capability[] = list.data?.capabilities ?? [];

  const [editing, setEditing] = useState<number | "new" | null>(null);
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
      setEditing(null);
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

  const startEdit = (c: Capability) => {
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
    setEditing(c.id);
    setErr("");
  };

  return (
    <div>
      <SectionTitle
        right={
          <PrimaryButton
            onClick={() => {
              setEditing("new");
              setForm(emptyCapForm);
              setErr("");
            }}
          >
            ＋ 登记新能力
          </PrimaryButton>
        }
      >
        能力中心
      </SectionTitle>

      <div className="mb-5 max-w-md">
        <TextInput
          aria-label="按关键词搜索能力"
          placeholder="按名称 / 触发关键词搜索，如：三维、抽帧、规范"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {editing !== null ? (
        <div
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--accent-dim)" }}
        >
          <p className="font-display mb-3 text-lg font-bold">
            {editing === "new" ? "登记新能力" : "编辑能力记录"}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="名称（必填）">
              <TextInput aria-label="能力名称" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="标识 slug（必填）" hint="全系统寻址用，如 viz3d">
              <TextInput aria-label="能力 slug" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
            </Field>
            <Field label="类型 kind" hint="skill / skill-pack / mcp-server / cli / knowledge-base …">
              <TextInput aria-label="能力类型" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} />
            </Field>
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
                <option value="wired">已接通</option>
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
                      id={`face-${face}`}
                      checked={checked}
                      onChange={(e) => {
                        const faces = { ...form.faces };
                        if (e.target.checked) faces[face] = "";
                        else delete faces[face];
                        setForm({ ...form, faces });
                      }}
                      className="h-5 w-5 shrink-0"
                    />
                    <label htmlFor={`face-${face}`} className="shrink-0 text-sm font-semibold">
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
            <GhostButton onClick={() => setEditing(null)}>取消</GhostButton>
          </div>
        </div>
      ) : null}

      {list.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : caps.length === 0 ? (
        <EmptyNote>没有匹配的能力记录。</EmptyNote>
      ) : (
        <div className="space-y-3">
          {caps.map((c) => (
            <div
              key={c.id}
              className="rounded-lg border p-4"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-lg font-bold">{c.name}</p>
                <span className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>
                  {c.slug}
                  {c.version ? ` · ${c.version}` : ""}
                </span>
                <Badge tone={c.status === "wired" ? "ok" : "accent"}>
                  {CAP_STATUS_LABEL[c.status]}
                </Badge>
                {c.license ? <Badge>{c.license}</Badge> : null}
              </div>
              <p className="mt-2 text-sm">{c.description}</p>

              <div className="mt-3 flex flex-wrap gap-2">
                {c.interfaces.map((i) => (
                  <span
                    key={i.face}
                    className="rounded-md border px-2 py-1 text-xs"
                    style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
                    title={i.note}
                  >
                    <strong style={{ color: "var(--accent)" }}>
                      {FACE_LABEL[i.face] ?? i.face}
                    </strong>
                    {i.note ? <span style={{ color: "var(--dim)" }}> · {i.note}</span> : null}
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
                {c.repo_url ? (
                  <a href={c.repo_url} target="_blank" rel="noreferrer" className="underline">
                    {c.repo_url}
                  </a>
                ) : null}
                {c.attribution ? <span> · {c.attribution}</span> : null}
                {c.notes ? <span> · {c.notes}</span> : null}
              </p>

              <div className="mt-3 flex gap-2">
                <GhostButton onClick={() => startEdit(c)}>编辑</GhostButton>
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
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- 模块 4：评价中心 ----------

function ScorePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
        {label}（1–5）
      </span>
      <div className="flex gap-1.5" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${label} ${n} 分`}
            onClick={() => onChange(n)}
            className="font-mono2 h-10 w-10 rounded-md border text-base"
            style={{
              borderColor: value === n ? "var(--accent)" : "var(--border)",
              background: value === n ? "var(--accent)" : "var(--surface2)",
              color: value === n ? "#1a1408" : "var(--text)",
            }}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

function ScoreDots({ label, value }: { label: string; value: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span style={{ color: "var(--dim)" }}>{label}</span>
      <span className="font-mono2 font-bold" style={{ color: "var(--accent)" }}>
        {value}/5
      </span>
    </span>
  );
}

function ReviewsModule({
  prefill,
}: {
  prefill: { project_id: number; scene_label: string; nonce: number } | null;
}) {
  const invalidate = useInvalidate();
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  const projectList: Project[] = projects.data?.projects ?? [];
  const [filter, setFilter] = useState<number | "all">("all");
  const reviews = useQuery({
    queryKey: ["reviews", filter],
    queryFn: () =>
      api.listReviews(filter === "all" ? {} : { project_id: filter }),
  });
  const reviewList: Review[] = reviews.data?.reviews ?? [];

  const [showForm, setShowForm] = useState(false);
  const [projectId, setProjectId] = useState<number>(0);
  const [sceneLabel, setSceneLabel] = useState("");
  const [moment, setMoment] = useState("");
  const [criterion, setCriterion] = useState("");
  const [resolveState, setResolveState] = useState<{
    expr: string;
    ok: boolean;
    text: string;
  } | null>(null);
  const [sv, setSv] = useState(3);
  const [se, setSe] = useState(3);
  const [sg, setSg] = useState(3);
  const [problem, setProblem] = useState("");
  const [change, setChange] = useState("");
  const [keep, setKeep] = useState("");
  // 锚定图引用行（label + ref，整表可为空；半填行提交时由服务端点名拒绝）
  const [shots, setShots] = useState<{ label: string; ref: string }[]>([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (projectId === 0 && projectList.length > 0) {
      setProjectId(projectList[0]?.id ?? 0);
    }
  }, [projectList, projectId]);

  // 从「对比」模块跳入写评价：预填项目与场景并展开表单
  useEffect(() => {
    if (!prefill) return;
    setProjectId(prefill.project_id);
    setFilter(prefill.project_id);
    setSceneLabel(prefill.scene_label);
    setShowForm(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.nonce]);

  // 时刻地址解析（MotionHarness resolve 语义，服务端按该项目规划数据计算）
  const resolve = useMutation({
    mutationFn: async (expr: string) =>
      await api.resolveMoment({ project_id: projectId, expr }),
    onSuccess: (r, expr) =>
      setResolveState({ expr, ok: true, text: r.description }),
    onError: (e, expr) =>
      setResolveState({ expr, ok: false, text: String(e) }),
  });

  // 联动视觉规划：所选项目的地址与时刻标记（MotionHarness 地址约定）供「时刻地址」选取
  const addrBook = useQuery({
    queryKey: ["addresses", projectId],
    queryFn: () => api.listProjectAddresses({ project_id: projectId }),
    enabled: projectId > 0,
  });
  const addrOptions: string[] = addrBook.data?.addresses ?? [];
  const momentOptions: string[] = addrBook.data?.moments ?? [];

  // 可选关联：本项目已完成的执行单（收据）
  const [runId, setRunId] = useState<number | "">("");
  const doneRuns = useQuery({
    queryKey: ["runs", projectId, "done"],
    queryFn: () => api.listRuns({ project_id: projectId, status: "done", purpose: "production" }),
    enabled: projectId > 0,
  });
  const doneRunList: Run[] = doneRuns.data?.runs ?? [];

  const create = useMutation({
    mutationFn: async () =>
      await api.createReview({
        project_id: projectId,
        run_id: runId === "" ? null : runId,
        scene_label: sceneLabel.trim(),
        moment: moment.trim(),
        criterion: criterion.trim(),
        score_visual: sv,
        score_expression: se,
        score_engineering: sg,
        problem: problem.trim(),
        change_needed: change.trim(),
        keep: keep.trim(),
        shots: shots.filter((s) => s.label.trim() || s.ref.trim()),
      }),
    onSuccess: () => {
      setShowForm(false);
      setSceneLabel("");
      setMoment("");
      setCriterion("");
      setResolveState(null);
      setRunId("");
      setProblem("");
      setChange("");
      setKeep("");
      setShots([]);
      setErr("");
      invalidate();
    },
    onError: (e) => setErr(String(e)),
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteReview({ id }),
    onSuccess: () => invalidate(),
  });

  const canSubmit =
    projectId > 0 &&
    sceneLabel.trim() &&
    problem.trim() &&
    change.trim() &&
    keep.trim() &&
    shots.every(
      (s) =>
        (s.label.trim() !== "" && s.ref.trim() !== "") ||
        (s.label.trim() === "" && s.ref.trim() === ""),
    );

  return (
    <div>
      <SectionTitle
        right={
          <PrimaryButton onClick={() => setShowForm(!showForm)}>
            {showForm ? "收起" : "＋ 写评价"}
          </PrimaryButton>
        }
      >
        评价与复盘
      </SectionTitle>

      {showForm ? (
        <div
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--accent-dim)" }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="所属项目">
              <Select
                aria-label="评价所属项目"
                value={projectId}
                onChange={(e) => {
                  setProjectId(Number(e.target.value));
                  setRunId("");
                }}
              >
                {projectList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="关联收据（可选）" hint="本项目已完成的执行单">
              <Select
                aria-label="评价关联收据"
                value={runId}
                onChange={(e) =>
                  setRunId(e.target.value === "" ? "" : Number(e.target.value))
                }
              >
                <option value="">不关联</option>
                {doneRunList.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="场景（必填）">
              <TextInput
                aria-label="评价场景"
                placeholder="如 scene-2"
                value={sceneLabel}
                onChange={(e) => setSceneLabel(e.target.value)}
              />
            </Field>
            <Field label="时刻地址" hint="可从该项目的地址/标记选取，也可手填">
              <TextInput
                aria-label="评价时刻地址"
                placeholder="如 hook.lineSettled 或 hook.ruleIn+6"
                value={moment}
                onChange={(e) => setMoment(e.target.value)}
              />
              <div className="mt-2">
                <Select
                  aria-label="从地址与标记中选取时刻"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setMoment(e.target.value);
                  }}
                >
                  <option value="">— 从地址 / 标记中选取 —</option>
                  {momentOptions.length > 0 ? (
                    <optgroup label="时刻标记（派生 + 自定义）">
                      {momentOptions.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </optgroup>
                  ) : null}
                  {addrOptions.length > 0 ? (
                    <optgroup label="地址（场景 / 图层）">
                      {addrOptions.map((a) => (
                        <option key={a} value={a}>{a}</option>
                      ))}
                    </optgroup>
                  ) : null}
                </Select>
              </div>
              <div className="mt-2">
                <GhostButton
                  ariaLabel="解析时刻地址"
                  disabled={projectId <= 0 || !moment.trim() || resolve.isPending}
                  onClick={() => resolve.mutate(moment.trim())}
                >
                  {resolve.isPending ? "解析中…" : "解析"}
                </GhostButton>
              </div>
              {resolveState && resolveState.expr === moment.trim() ? (
                <p
                  className="mt-2 font-mono2 text-xs leading-relaxed"
                  style={{
                    color: resolveState.ok ? "var(--ok)" : "var(--danger)",
                  }}
                >
                  {resolveState.ok ? "解析：" : ""}
                  {resolveState.text}
                </p>
              ) : null}
            </Field>
            <Field
              label="评价标准（可选）"
              hint="场景在某个对比中时，保存时自动取该对比的标准"
            >
              <TextInput
                aria-label="评价标准"
                placeholder="如 第一次尝试最好的版本"
                value={criterion}
                onChange={(e) => setCriterion(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap gap-6">
            <ScorePicker label="视觉" value={sv} onChange={setSv} />
            <ScorePicker label="表达" value={se} onChange={setSe} />
            <ScorePicker label="工程" value={sg} onChange={setSg} />
          </div>
          <div className="mt-4 grid gap-3">
            <Field label="问题在哪（必填）">
              <TextArea aria-label="评价问题" rows={2} value={problem} onChange={(e) => setProblem(e.target.value)} />
            </Field>
            <Field label="需要修改（必填）">
              <TextArea aria-label="评价需要修改" rows={2} value={change} onChange={(e) => setChange(e.target.value)} />
            </Field>
            <Field label="必须保留（必填）">
              <TextArea aria-label="评价必须保留" rows={2} value={keep} onChange={(e) => setKeep(e.target.value)} />
            </Field>
          </div>
          <div className="mt-4">
            <p className="text-sm font-semibold">
              锚定图（可选）
              <span className="ml-2 text-xs font-normal" style={{ color: "var(--dim)" }}>
                引用式锚定：填截图的标签与工作区相对路径 / 文件名，不上传图片本身
              </span>
            </p>
            {shots.length > 0 ? (
              <div className="mt-2 space-y-2">
                {shots.map((s, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <div className="min-w-36 flex-1">
                      <TextInput
                        aria-label={`锚定图 ${i + 1} 标签`}
                        placeholder="标签，如 三机位审核图"
                        value={s.label}
                        onChange={(e) =>
                          setShots((prev) =>
                            prev.map((p, j) =>
                              j === i ? { ...p, label: e.target.value } : p,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="min-w-52 flex-[2]">
                      <TextInput
                        aria-label={`锚定图 ${i + 1} 引用路径`}
                        placeholder="引用路径，如 viz3d-run/e2e/review.png"
                        value={s.ref}
                        onChange={(e) =>
                          setShots((prev) =>
                            prev.map((p, j) =>
                              j === i ? { ...p, ref: e.target.value } : p,
                            ),
                          )
                        }
                      />
                    </div>
                    <GhostButton
                      danger
                      ariaLabel={`删除锚定图 ${i + 1}`}
                      onClick={() =>
                        setShots((prev) => prev.filter((_, j) => j !== i))
                      }
                    >
                      删除
                    </GhostButton>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="mt-2">
              <GhostButton
                ariaLabel="添加锚定图"
                onClick={() => setShots((prev) => [...prev, { label: "", ref: "" }])}
              >
                ＋ 添加锚定图
              </GhostButton>
            </div>
          </div>
          {err ? (
            <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
          ) : null}
          <div className="mt-4">
            <PrimaryButton disabled={!canSubmit || create.isPending} onClick={() => create.mutate()}>
              提交评价
            </PrimaryButton>
          </div>
        </div>
      ) : null}

      <div className="mb-5 max-w-sm">
        <Field label="按项目筛选">
          <Select
            aria-label="评价按项目筛选"
            value={filter}
            onChange={(e) =>
              setFilter(e.target.value === "all" ? "all" : Number(e.target.value))
            }
          >
            <option value="all">全部项目</option>
            {projectList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {reviews.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : reviewList.length === 0 ? (
        <EmptyNote>还没有评价记录。看完一版产物后，把问题、改动与保留项记到这里。</EmptyNote>
      ) : (
        <div className="space-y-3">
          {reviewList.map((r) => (
            <div
              key={r.id}
              className="rounded-lg border p-4"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-mono2 font-bold" style={{ color: "var(--accent)" }}>
                  {r.scene_label}
                </span>
                {r.moment ? (
                  <span className="font-mono2" style={{ color: "var(--dim)" }}>
                    {r.moment}
                  </span>
                ) : null}
                <Badge>{r.project_name}</Badge>
                {r.criterion ? (
                  <Badge tone="accent">标准：{r.criterion}</Badge>
                ) : null}
                {r.run_title ? (
                  <Badge tone="ok">关联收据：{r.run_title}</Badge>
                ) : null}
                <span style={{ color: "var(--dim)" }}>{fmtDate(r.created_at)}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-4 text-sm">
                <ScoreDots label="视觉" value={r.score_visual} />
                <ScoreDots label="表达" value={r.score_expression} />
                <ScoreDots label="工程" value={r.score_engineering} />
              </div>
              {r.moment_resolved ? (
                <p
                  className="mt-2 font-mono2 text-xs leading-relaxed"
                  style={{ color: "var(--dim)" }}
                >
                  时刻解析：{r.moment_resolved.description}
                </p>
              ) : null}
              <dl className="mt-3 space-y-1.5 text-sm">
                <div className="flex gap-2">
                  <dt className="shrink-0 font-semibold" style={{ color: "var(--danger)" }}>问题</dt>
                  <dd className="whitespace-pre-wrap">{r.problem}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="shrink-0 font-semibold" style={{ color: "var(--accent)" }}>修改</dt>
                  <dd className="whitespace-pre-wrap">{r.change_needed}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="shrink-0 font-semibold" style={{ color: "var(--ok)" }}>保留</dt>
                  <dd className="whitespace-pre-wrap">{r.keep}</dd>
                </div>
              </dl>
              {r.shots.length > 0 ? (
                <div className="mt-3">
                  <p className="text-xs font-semibold" style={{ color: "var(--dim)" }}>
                    锚定图
                  </p>
                  <ul className="mt-1 space-y-1">
                    {r.shots.map((s, i) => (
                      <li key={i} className="font-mono2 text-xs leading-relaxed">
                        <span>{s.label}</span>
                        <span className="ml-2" style={{ color: "var(--dim)" }}>
                          {s.ref}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="mt-3">
                <GhostButton danger onClick={() => del.mutate(r.id)}>
                  删除
                </GhostButton>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- 模块：对比工作台（V0.4 实验室半自动比较） ----------
// 一组场景（可跨项目、可重复）横向成列，每列带该场景最新评价摘要（平均分/三维/时间）；
// criterion 是建对比时定的评价标准，新评价的场景在对比中时服务端自动取它。

function ComparisonsModule({
  onWriteReview, projectId,
}: {
  onWriteReview: (projectId: number, sceneLabel: string) => void;
  projectId?: number | null;
}) {
  const invalidate = useInvalidate();
  const list = useQuery({
    queryKey: ["comparisons"],
    queryFn: () => api.listComparisons({}),
  });
  const comparisons: Comparison[] = list.data?.comparisons ?? [];
  const [selectedId, setSelectedId] = useState<number | null>(null);
  useEffect(() => {
    if (comparisons.length === 0) {
      if (selectedId !== null) setSelectedId(null);
      return;
    }
    if (
      selectedId === null ||
      !comparisons.some((c) => c.id === selectedId)
    ) {
      setSelectedId(comparisons[0]?.id ?? null);
    }
  }, [comparisons, selectedId]);
  const detail = useQuery({
    queryKey: ["comparison", selectedId],
    queryFn: () => api.getComparison({ id: selectedId ?? 0 }),
    enabled: selectedId !== null,
  });
  const comp = detail.data?.comparison ?? null;
  const columns: ComparisonSceneCol[] = detail.data?.scenes ?? [];

  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  const projectList: Project[] = projects.data?.projects ?? [];

  // ----- 新建对比表单 -----
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [criterion, setCriterion] = useState("");
  const [pickProjectId, setPickProjectId] = useState(projectId ?? 0);
  const [picked, setPicked] = useState<{ id: number; label: string }[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (pickProjectId === 0 && projectList.length > 0) {
      setPickProjectId(projectList[0]?.id ?? 0);
    }
  }, [projectList, pickProjectId]);
  const pickScenes = useQuery({
    queryKey: ["scenes", pickProjectId],
    queryFn: () => api.listScenes({ project_id: pickProjectId }),
    enabled: pickProjectId > 0,
  });
  const pickSceneList: Scene[] = pickScenes.data?.scenes ?? [];
  const pickProjectName =
    projectList.find((p) => p.id === pickProjectId)?.name ?? "";

  const create = useMutation({
    mutationFn: async () =>
      await api.createComparison({
        name: name.trim(),
        criterion: criterion.trim(),
        scene_ids: picked.map((p) => p.id),
      }),
    onSuccess: (r) => {
      setSelectedId(r.id);
      setShowCreate(false);
      setName("");
      setCriterion("");
      setPicked([]);
      setErr("");
      invalidate();
    },
    onError: (e) => setErr(String(e)),
  });

  // ----- 详情页追加场景 -----
  const [addProjectId, setAddProjectId] = useState(projectId ?? 0);
  const [addSceneId, setAddSceneId] = useState(0);
  useEffect(() => {
    if (addProjectId === 0 && projectList.length > 0) {
      setAddProjectId(projectList[0]?.id ?? 0);
    }
  }, [projectList, addProjectId]);
  const addScenes = useQuery({
    queryKey: ["scenes", addProjectId],
    queryFn: () => api.listScenes({ project_id: addProjectId }),
    enabled: addProjectId > 0,
  });
  const addSceneList: Scene[] = addScenes.data?.scenes ?? [];
  useEffect(() => {
    if (addSceneList.length > 0) {
      const first = addSceneList[0];
      if (first && !addSceneList.some((s) => s.id === addSceneId)) {
        setAddSceneId(first.id);
      }
    }
  }, [addSceneList, addSceneId]);
  const addScene = useMutation({
    mutationFn: async () =>
      await api.addComparisonScene({
        comparison_id: selectedId ?? 0,
        scene_id: addSceneId,
      }),
    onSuccess: () => invalidate(),
    onError: (e) => setErr(String(e)),
  });
  const removeScene = useMutation({
    mutationFn: async (linkId: number) =>
      await api.removeComparisonScene({ link_id: linkId }),
    onSuccess: () => invalidate(),
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const delComparison = useMutation({
    mutationFn: async () => await api.deleteComparison({ id: selectedId ?? 0 }),
    onSuccess: () => {
      setConfirmDelete(false);
      setSelectedId(null);
      invalidate();
    },
  });

  return (
    <div>
      <SectionTitle
        right={
          <PrimaryButton onClick={() => setShowCreate(!showCreate)}>
            {showCreate ? "收起" : "＋ 新建对比"}
          </PrimaryButton>
        }
      >
        方案对比
      </SectionTitle>

      {showCreate ? (
        <div
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--accent-dim)" }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="对比名称（可选）" hint="留空自动生成「对比 N」">
              <TextInput
                aria-label="对比名称"
                placeholder="如 开场三版对比"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="评价标准 criterion（可选）" hint="如 第一次尝试最好的版本 / 最稳定的版本">
              <TextInput
                aria-label="对比评价标准"
                placeholder="这组对比按什么标准评"
                value={criterion}
                onChange={(e) => setCriterion(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="从项目里选场景" hint="可切换项目跨项目选，顺序即列序">
              <Select
                aria-label="选场景的项目"
                value={pickProjectId}
                onChange={(e) => setPickProjectId(Number(e.target.value))}
              >
                {projectList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div>
              <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
                已选 {picked.length} 个场景
              </span>
              <div className="flex flex-wrap gap-1.5">
                {picked.length === 0 ? (
                  <span className="text-sm" style={{ color: "var(--dim)" }}>
                    还没选场景（也可以先建空对比，之后再加）
                  </span>
                ) : (
                  picked.map((p, i) => (
                    <button
                      key={`${p.id}-${i}`}
                      type="button"
                      aria-label={`移除已选场景 ${p.label}`}
                      onClick={() =>
                        setPicked(picked.filter((_, j) => j !== i))
                      }
                      className="rounded-full border px-2 py-0.5 text-xs"
                      style={{ borderColor: "var(--accent-dim)", color: "var(--text)" }}
                    >
                      {i + 1}. {p.label} ✕
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
          <div className="mt-3 space-y-1.5">
            {pickSceneList.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--dim)" }}>
                这个项目还没有场景。
              </p>
            ) : (
              pickSceneList.map((s) => {
                const on = picked.some((p) => p.id === s.id);
                return (
                  <label
                    key={s.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm"
                    style={{
                      borderColor: on ? "var(--accent-dim)" : "var(--border)",
                      background: "var(--surface2)",
                    }}
                  >
                    <input
                      type="checkbox"
                      aria-label={`选择场景 ${s.title}`}
                      checked={on}
                      onChange={() =>
                        setPicked(
                          on
                            ? picked.filter((p) => p.id !== s.id)
                            : [
                                ...picked,
                                {
                                  id: s.id,
                                  label: `${pickProjectName} · ${s.title}（${s.slug}）`,
                                },
                              ],
                        )
                      }
                    />
                    <span className="font-semibold">{s.title}</span>
                    <span className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>
                      {s.slug}
                    </span>
                    <span className="text-xs" style={{ color: "var(--dim)" }}>
                      {s.dur_seconds !== null
                        ? `${s.dur_seconds}s`
                        : "时长未设定"}
                    </span>
                  </label>
                );
              })
            )}
          </div>
          {err ? (
            <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
          ) : null}
          <div className="mt-4">
            <PrimaryButton
              disabled={create.isPending}
              onClick={() => create.mutate()}
            >
              建对比
            </PrimaryButton>
          </div>
        </div>
      ) : null}

      {list.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : comparisons.length === 0 ? (
        <EmptyNote>
          还没有对比。把几个版本的场景（可以跨项目）拉到一起横向比较，再逐列写评价——评价标准在建对比时定。
        </EmptyNote>
      ) : (
        <>
          <div
            className="mb-5 flex flex-wrap gap-2"
            role="group"
            aria-label="选择对比"
          >
            {comparisons.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={selectedId === c.id}
                onClick={() => {
                  setSelectedId(c.id);
                  setConfirmDelete(false);
                }}
                className="rounded-full border px-4 py-1.5 text-sm"
                style={{
                  borderColor:
                    selectedId === c.id ? "var(--accent)" : "var(--border)",
                  color: selectedId === c.id ? "var(--accent)" : "var(--text)",
                  background:
                    selectedId === c.id ? "var(--surface2)" : "transparent",
                }}
              >
                {c.name}（{c.scene_count} 场）
              </button>
            ))}
          </div>

          {comp ? (
            <div>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <h3 className="font-display text-xl font-bold">{comp.name}</h3>
                {comp.criterion ? (
                  <Badge tone="accent">评价标准：{comp.criterion}</Badge>
                ) : (
                  <Badge>未定评价标准</Badge>
                )}
                <span className="text-sm" style={{ color: "var(--dim)" }}>
                  建于 {fmtDate(comp.created_at)}
                </span>
                {!confirmDelete ? (
                  <GhostButton danger onClick={() => setConfirmDelete(true)}>
                    删除对比
                  </GhostButton>
                ) : (
                  <>
                    <span className="text-sm" style={{ color: "var(--danger)" }}>
                      确认删除这个对比？（场景本身不删）
                    </span>
                    <PrimaryButton
                      disabled={delComparison.isPending}
                      onClick={() => delComparison.mutate()}
                    >
                      确认删除
                    </PrimaryButton>
                    <GhostButton onClick={() => setConfirmDelete(false)}>
                      取消
                    </GhostButton>
                  </>
                )}
              </div>

              {columns.length === 0 ? (
                <EmptyNote>这个对比里还没有场景。用下方「加入场景」添加。</EmptyNote>
              ) : (
                <div
                  className="grid gap-3"
                  style={{
                    gridTemplateColumns:
                      "repeat(auto-fit, minmax(230px, 1fr))",
                  }}
                >
                  {columns.map((col) => (
                    <div
                      key={col.link_id}
                      className="flex flex-col rounded-lg border p-4"
                      style={{
                        background: "var(--surface)",
                        borderColor: "var(--border)",
                      }}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{col.scene_title}</span>
                        <Badge>{col.project_name}</Badge>
                      </div>
                      <p
                        className="mt-1 font-mono2 text-xs"
                        style={{ color: "var(--dim)" }}
                      >
                        {col.scene_slug} ·{" "}
                        {col.dur_seconds !== null
                          ? `${col.dur_seconds}s（${col.dur_frames} 帧）`
                          : "时长未设定"}
                      </p>
                      {col.latest_review ? (
                        <div className="mt-3">
                          <div className="flex items-baseline gap-2">
                            <span
                              className="font-mono2 text-3xl font-bold"
                              style={{ color: "var(--accent)" }}
                            >
                              {col.latest_review.avg}
                            </span>
                            <span className="text-sm" style={{ color: "var(--dim)" }}>
                              最新评价平均分
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                            <ScoreDots label="视觉" value={col.latest_review.score_visual} />
                            <ScoreDots label="表达" value={col.latest_review.score_expression} />
                            <ScoreDots label="工程" value={col.latest_review.score_engineering} />
                          </div>
                          <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>
                            {fmtDate(col.latest_review.created_at)}
                          </p>
                          {col.latest_review.first_shot ? (
                            <p
                              className="mt-1 font-mono2 text-xs leading-relaxed"
                              style={{ color: "var(--dim)" }}
                            >
                              锚定图：{col.latest_review.first_shot.label} ·{" "}
                              {col.latest_review.first_shot.ref}
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <p className="mt-3 text-sm" style={{ color: "var(--dim)" }}>
                          暂无评价
                        </p>
                      )}
                      <div className="mt-auto flex gap-2 pt-4">
                        <PrimaryButton
                          onClick={() =>
                            onWriteReview(col.project_id, col.scene_slug)
                          }
                        >
                          写评价
                        </PrimaryButton>
                        <GhostButton
                          danger
                          ariaLabel={`从对比中移除场景 ${col.scene_title}`}
                          onClick={() => removeScene.mutate(col.link_id)}
                        >
                          移除
                        </GhostButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div
                className="mt-5 rounded-lg border p-4"
                style={{ background: "var(--surface)", borderColor: "var(--border)" }}
              >
                <p className="mb-3 text-sm font-semibold">加入场景（可重复加同一场景）</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="项目">
                    <Select
                      aria-label="加入场景的项目"
                      value={addProjectId}
                      onChange={(e) => setAddProjectId(Number(e.target.value))}
                    >
                      {projectList.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="场景">
                    <Select
                      aria-label="要加入的场景"
                      value={addSceneId}
                      onChange={(e) => setAddSceneId(Number(e.target.value))}
                    >
                      {addSceneList.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}（{s.slug}）
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="flex items-end">
                    <PrimaryButton
                      disabled={
                        addProjectId <= 0 || addSceneId <= 0 || addScene.isPending
                      }
                      onClick={() => addScene.mutate()}
                    >
                      加入
                    </PrimaryButton>
                  </div>
                </div>
                {err ? (
                  <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
                ) : null}
              </div>
            </div>
          ) : detail.isPending ? (
            <p style={{ color: "var(--dim)" }}>加载中…</p>
          ) : null}
        </>
      )}
    </div>
  );
}

// ---------- 模块 5：经验沉淀 ----------

function LessonsModule() {
  const invalidate = useInvalidate();
  const [filter, setFilter] = useState<LessonStatus | "all">("all");
  const lessons = useQuery({
    queryKey: ["lessons", filter],
    queryFn: () => api.listLessons(filter === "all" ? {} : { status: filter }),
  });
  const lessonList: Lesson[] = lessons.data?.lessons ?? [];

  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [rule, setRule] = useState("");
  const [why, setWhy] = useState("");
  const [check, setCheck] = useState("");
  const [triggersText, setTriggersText] = useState("");
  const [status, setStatus] = useState<LessonStatus>("candidate");
  const [failReason, setFailReason] = useState("");
  const [source, setSource] = useState("");
  const [err, setErr] = useState("");
  const [failDraft, setFailDraft] = useState<{ id: number; reason: string } | null>(null);

  const upsert = useMutation({
    mutationFn: async () =>
      await api.upsertLesson({
        id: typeof editing === "number" ? editing : undefined,
        rule: rule.trim(),
        why: why.trim(),
        check_text: check.trim(),
        triggers: triggersText
          .split(/[、,，;；\s]+/)
          .map((t) => t.trim())
          .filter(Boolean),
        status,
        fail_reason: status === "failed" ? failReason.trim() : "",
        source_project: source.trim(),
      }),
    onSuccess: () => {
      setEditing(null);
      setErr("");
      invalidate();
    },
    onError: (e) => setErr(String(e)),
  });
  const setSt = useMutation({
    mutationFn: async (args: { id: number; status: LessonStatus; fail_reason?: string }) =>
      await api.setLessonStatus({
        id: args.id,
        status: args.status,
        fail_reason: args.fail_reason ?? "",
      }),
    onSuccess: () => {
      setFailDraft(null);
      invalidate();
    },
    onError: (e) => setErr(String(e)),
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteLesson({ id }),
    onSuccess: () => invalidate(),
  });

  const startEdit = (l: Lesson) => {
    setEditing(l.id);
    setRule(l.rule);
    setWhy(l.why);
    setCheck(l.check_text);
    setTriggersText(l.triggers.join("、"));
    setStatus(l.status);
    setFailReason(l.fail_reason);
    setSource(l.source_project);
    setErr("");
  };

  const tone = (s: LessonStatus): "dim" | "ok" | "danger" =>
    s === "verified" ? "ok" : s === "failed" ? "danger" : "dim";

  return (
    <div>
      <SectionTitle
        right={
          <PrimaryButton
            onClick={() => {
              setEditing("new");
              setRule("");
              setWhy("");
              setCheck("");
              setTriggersText("");
              setStatus("candidate");
              setFailReason("");
              setSource("");
              setErr("");
            }}
          >
            ＋ 记一条经验
          </PrimaryButton>
        }
      >
        经验沉淀
      </SectionTitle>

      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="按状态筛选经验">
        {(["all", "candidate", "verified", "failed"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={filter === s}
            onClick={() => setFilter(s)}
            className="rounded-full border px-4 py-1.5 text-sm"
            style={{
              borderColor: filter === s ? "var(--accent)" : "var(--border)",
              color: filter === s ? "var(--accent)" : "var(--text)",
              background: filter === s ? "var(--surface2)" : "transparent",
            }}
          >
            {s === "all" ? "全部" : LESSON_STATUS_LABEL[s]}
          </button>
        ))}
      </div>

      {editing !== null ? (
        <div
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--accent-dim)" }}
        >
          <p className="font-display mb-3 text-lg font-bold">
            {editing === "new" ? "新经验" : "编辑经验"}
          </p>
          <div className="grid gap-3">
            <Field label="规则 Rule（必填）">
              <TextArea aria-label="经验规则" rows={2} value={rule} onChange={(e) => setRule(e.target.value)} />
            </Field>
            <Field label="为什么 Why（必填）" hint="引评价结论或当时的原话">
              <TextArea aria-label="经验为什么" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} />
            </Field>
            <Field label="怎么验 Check（必填）" hint="可测量的验收法">
              <TextArea aria-label="经验怎么验" rows={2} value={check} onChange={(e) => setCheck(e.target.value)} />
            </Field>
            <Field
              label="触发词 triggers"
              hint="用顿号 / 逗号分隔；生成任务包时以场景文本匹配——已验证命中自动带入包、失败命中作反模式警告、候选不带入"
            >
              <TextInput
                aria-label="经验触发词"
                placeholder="如 尾帧、拼接、视频段"
                value={triggersText}
                onChange={(e) => setTriggersText(e.target.value)}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="状态">
                <Select aria-label="经验状态" value={status} onChange={(e) => setStatus(e.target.value as LessonStatus)}>
                  <option value="candidate">候选</option>
                  <option value="verified">已验证</option>
                  <option value="failed">失败</option>
                </Select>
              </Field>
              <Field label="来源项目">
                <TextInput aria-label="经验来源项目" value={source} onChange={(e) => setSource(e.target.value)} />
              </Field>
            </div>
            {status === "failed" ? (
              <Field label="失败原因（必填）">
                <TextArea aria-label="经验失败原因" rows={2} value={failReason} onChange={(e) => setFailReason(e.target.value)} />
              </Field>
            ) : null}
          </div>
          {err ? (
            <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
          ) : null}
          <div className="mt-4 flex gap-2">
            <PrimaryButton
              disabled={
                !rule.trim() || !why.trim() || !check.trim() ||
                (status === "failed" && !failReason.trim()) || upsert.isPending
              }
              onClick={() => upsert.mutate()}
            >
              保存经验
            </PrimaryButton>
            <GhostButton onClick={() => setEditing(null)}>取消</GhostButton>
          </div>
        </div>
      ) : null}

      {lessons.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : lessonList.length === 0 ? (
        <EmptyNote>这个状态下还没有经验条目。</EmptyNote>
      ) : (
        <div className="space-y-3">
          {lessonList.map((l) => (
            <div
              key={l.id}
              className="rounded-lg border p-4"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={tone(l.status)}>{LESSON_STATUS_LABEL[l.status]}</Badge>
                {l.source_project ? <Badge>{l.source_project}</Badge> : null}
                <span className="text-xs" style={{ color: "var(--dim)" }}>
                  {fmtDate(l.created_at)}
                </span>
              </div>
              <dl className="mt-3 space-y-2 text-sm">
                <div>
                  <dt className="font-mono2 text-xs font-bold" style={{ color: "var(--accent)" }}>RULE</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap text-base">{l.rule}</dd>
                </div>
                <div>
                  <dt className="font-mono2 text-xs font-bold" style={{ color: "var(--dim)" }}>WHY</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap">{l.why}</dd>
                </div>
                <div>
                  <dt className="font-mono2 text-xs font-bold" style={{ color: "var(--dim)" }}>CHECK</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap">{l.check_text}</dd>
                </div>
                {l.status === "failed" && l.fail_reason ? (
                  <div>
                    <dt className="font-mono2 text-xs font-bold" style={{ color: "var(--danger)" }}>失败原因</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap">{l.fail_reason}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="font-mono2 text-xs font-bold" style={{ color: "var(--dim)" }}>触发词 TRIGGERS</dt>
                  <dd className="mt-1">
                    {l.triggers.length > 0 ? (
                      <span className="flex flex-wrap gap-1.5">
                        {l.triggers.map((t) => (
                          <Chip key={t}>{t}</Chip>
                        ))}
                      </span>
                    ) : (
                      <span style={{ color: "var(--dim)" }}>
                        未设置（不会被任务包自动带入）
                      </span>
                    )}
                  </dd>
                </div>
              </dl>

              {failDraft?.id === l.id ? (
                <div className="mt-3 rounded-md border p-3" style={{ borderColor: "var(--danger)", background: "var(--surface2)" }}>
                  <Field label="失败原因（必填）">
                    <TextArea
                      aria-label="转失败的原因"
                      rows={2}
                      value={failDraft.reason}
                      onChange={(e) => setFailDraft({ id: l.id, reason: e.target.value })}
                    />
                  </Field>
                  <div className="mt-2 flex gap-2">
                    <PrimaryButton
                      disabled={!failDraft.reason.trim() || setSt.isPending}
                      onClick={() => setSt.mutate({ id: l.id, status: "failed", fail_reason: failDraft.reason.trim() })}
                    >
                      确认转失败
                    </PrimaryButton>
                    <GhostButton onClick={() => setFailDraft(null)}>取消</GhostButton>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {l.status !== "candidate" ? (
                    <GhostButton onClick={() => setSt.mutate({ id: l.id, status: "candidate" })}>转候选</GhostButton>
                  ) : null}
                  {l.status !== "verified" ? (
                    <GhostButton onClick={() => setSt.mutate({ id: l.id, status: "verified" })}>转已验证</GhostButton>
                  ) : null}
                  {l.status !== "failed" ? (
                    <GhostButton danger onClick={() => setFailDraft({ id: l.id, reason: "" })}>转失败</GhostButton>
                  ) : null}
                  <GhostButton onClick={() => startEdit(l)}>编辑</GhostButton>
                  <GhostButton danger onClick={() => del.mutate(l.id)}>删除</GhostButton>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- 模块 6：数据管理（全量导出 / 导入） ----------

// ---------- 模块 7：操作日志 ----------

type OpLog = ApiResponse<typeof api, "listLogs">["logs"][number];

const LOG_MODULE_LABEL: Record<string, string> = {
  reviewcase: "审查案件",
  project: "项目",
  version: "版本",
  scene: "场景",
  guide: "指南",
  capability: "能力",
  lesson: "经验",
  review: "评价",
  comparison: "对比",
  run: "执行单",
  annotation: "批注",
  receipt: "收据",
  recipe3d: "三维配方",
  colorscheme: "配色方案",
  collection: "收藏",
  taskpack: "任务包",
  data: "数据管理",
  system: "系统",
  log: "日志",
};

const LOG_RESULT_META: Record<
  OpLog["result"],
  { label: string; tone: "ok" | "accent" | "danger" }
> = {
  success: { label: "成功", tone: "ok" },
  rejected: { label: "拒绝", tone: "accent" },
  failed: { label: "失败", tone: "danger" },
};

function LogsModule() {
  const invalidate = useInvalidate();
  const [moduleFilter, setModuleFilter] = useState("");
  const [resultFilter, setResultFilter] = useState<"" | OpLog["result"]>("");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [capDraft, setCapDraft] = useState("");
  const [msg, setMsg] = useState("");

  const list = useQuery({
    queryKey: ["logs", moduleFilter, resultFilter, query],
    queryFn: () =>
      api.listLogs({
        module: moduleFilter,
        result: resultFilter,
        query,
        limit: 200,
      }),
  });
  const logs: OpLog[] = list.data?.logs ?? [];
  const counts = list.data?.counts ?? { success: 0, rejected: 0, failed: 0 };
  const totalAll = counts.success + counts.rejected + counts.failed;
  const cap = list.data?.cap ?? 2000;

  const exp = useMutation({
    mutationFn: async () =>
      await api.exportLogs({
        module: moduleFilter,
        result: resultFilter,
        query,
      }),
    onSuccess: (r) => {
      downloadText("creative-harness-logs.json", r.json);
      setMsg(`已导出 ${r.count} 条日志（与当前筛选计数一致）`);
    },
    onError: (e) => setMsg(`导出失败：${String(e)}`),
  });
  const clear = useMutation({
    mutationFn: async () => await api.clearLogs({}),
    onSuccess: () => {
      setConfirmClear(false);
      setExpanded(null);
      setMsg("日志已清空。");
      invalidate();
    },
    onError: (e) => setMsg(`清空失败：${String(e)}`),
  });
  const saveCap = useMutation({
    mutationFn: async () =>
      await api.setLogCap({
        cap: Math.min(10000, Math.max(500, intOr(capDraft, 2000))),
      }),
    onSuccess: () => {
      setMsg("日志上限已保存，超限部分已按新上限修剪最旧条目。");
      invalidate();
    },
    onError: (e) => setMsg(`保存上限失败：${String(e)}`),
  });

  return (
    <div>
      <SectionTitle>日志</SectionTitle>
      <p className="mb-4 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        统一操作日志（服务端记录）：所有写操作与关键动作各记一条，校验拒绝与服务端错误带原因原文入日志，方便测试阶段维护排障。只记摘要与计数，任务包全文、导入文件全文、指南全文不入日志。滚动保留上限 {cap}{" "}
        条，超限自动删最旧。
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone="ok">成功 {counts.success}</Badge>
        <Badge tone="accent">拒绝 {counts.rejected}</Badge>
        <Badge tone="danger">失败 {counts.failed}</Badge>
        <span className="text-sm" style={{ color: "var(--dim)" }}>
          共 {totalAll} 条（当前筛选 {list.data?.total ?? 0} 条）
        </span>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="按模块筛选">
          <Select
            aria-label="按模块筛选日志"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
          >
            <option value="">全部模块</option>
            {Object.entries(LOG_MODULE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="按结果筛选">
          <Select
            aria-label="按结果筛选日志"
            value={resultFilter}
            onChange={(e) =>
              setResultFilter(e.target.value as "" | OpLog["result"])
            }
          >
            <option value="">全部结果</option>
            <option value="success">成功</option>
            <option value="rejected">拒绝</option>
            <option value="failed">失败</option>
          </Select>
        </Field>
        <Field label="关键词">
          <TextInput
            aria-label="按关键词筛选日志"
            placeholder="动作 / 对象 / 详情关键词"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </Field>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <GhostButton onClick={() => exp.mutate()} ariaLabel="导出日志 JSON">
          {exp.isPending ? "导出中…" : "导出日志 JSON"}
        </GhostButton>
        {!confirmClear ? (
          <GhostButton
            danger
            onClick={() => setConfirmClear(true)}
            ariaLabel="清空全部日志"
          >
            清空日志
          </GhostButton>
        ) : (
          <>
            <span className="text-sm" style={{ color: "var(--danger)" }}>
              确认清空全部 {totalAll} 条日志？此操作不可恢复。
            </span>
            <GhostButton
              danger
              onClick={() => clear.mutate()}
              ariaLabel="确认清空全部日志"
            >
              {clear.isPending ? "清空中…" : "确认清空"}
            </GhostButton>
            <GhostButton onClick={() => setConfirmClear(false)}>取消</GhostButton>
          </>
        )}
        <div className="flex items-end gap-2">
          <Field label="保留上限（500–10000）">
            <TextInput
              aria-label="日志保留上限"
              type="number"
              min={500}
              max={10000}
              placeholder={String(cap)}
              value={capDraft}
              onChange={(e) => setCapDraft(e.target.value)}
            />
          </Field>
          <GhostButton
            onClick={() => saveCap.mutate()}
            ariaLabel="保存日志保留上限"
          >
            保存上限
          </GhostButton>
        </div>
      </div>
      {msg ? (
        <p className="mb-3 text-sm" style={{ color: "var(--accent)" }}>
          {msg}
        </p>
      ) : null}

      {list.isPending ? (
        <EmptyNote>加载日志中…</EmptyNote>
      ) : logs.length === 0 ? (
        <EmptyNote>
          {totalAll === 0
            ? "还没有日志。做任意写操作（建项目、改场景、推进执行单）后这里会出现记录，被拒的操作也会带原因记下来。"
            : "当前筛选下没有日志，换个筛选条件试试。"}
        </EmptyNote>
      ) : (
        <ul className="space-y-2">
          {logs.map((l) => {
            const meta = LOG_RESULT_META[l.result];
            const isOpen = expanded === l.id;
            return (
              <li
                key={l.id}
                className="rounded-lg border p-3"
                style={{
                  background: "var(--surface)",
                  borderColor: "var(--border)",
                }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="font-mono2 text-xs"
                    style={{ color: "var(--dim)" }}
                  >
                    {new Date(l.created_at).toLocaleString()}
                  </span>
                  <Badge>{LOG_MODULE_LABEL[l.module] ?? l.module}</Badge>
                  <span className="font-semibold">{l.action}</span>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  {l.detail ? (
                    <GhostButton
                      ariaLabel={`${isOpen ? "收起" : "展开"}日志 ${l.id} 详情`}
                      onClick={() => setExpanded(isOpen ? null : l.id)}
                    >
                      {isOpen ? "收起详情" : "详情"}
                    </GhostButton>
                  ) : null}
                </div>
                <p
                  className="mt-1.5 text-sm"
                  style={{ color: "var(--dim)" }}
                >
                  {l.target_type ? `${l.target_type}` : ""}
                  {l.target_id !== null ? ` #${l.target_id}` : ""}
                  {l.target_label ? ` · ${l.target_label}` : ""}
                </p>
                {isOpen && l.detail ? (
                  <p
                    className="mt-2 whitespace-pre-wrap rounded-md p-3 text-sm"
                    style={{ background: "var(--surface2)" }}
                  >
                    {l.detail}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {logs.length >= 200 && (list.data?.total ?? 0) > logs.length ? (
        <p className="mt-3 text-sm" style={{ color: "var(--dim)" }}>
          当前筛选共 {list.data?.total} 条，列表只显示最近 200 条；导出 JSON
          可拿到全量。
        </p>
      ) : null}
    </div>
  );
}

function DataModule() {
  const invalidate = useInvalidate();
  const [exportJson, setExportJson] = useState("");
  const [importJson, setImportJson] = useState("");
  const [confirmImport, setConfirmImport] = useState(false);
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const [includeLogs, setIncludeLogs] = useState(true);

  const exp = useMutation({
    mutationFn: async () => await api.exportAll({ include_logs: includeLogs }),
    onSuccess: (r) => {
      setExportJson(r.json);
      setCopied(false);
      setMsg("");
    },
  });
  const imp = useMutation({
    mutationFn: async () => await api.importAll({ json: importJson }),
    onSuccess: () => {
      setConfirmImport(false);
      setMsg("导入完成：现有数据已按备份重建。");
      invalidate();
    },
    onError: (e) => setMsg(`导入失败：${String(e)}`),
  });

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setImportJson(await file.text());
    setConfirmImport(false);
    setMsg(`已载入文件 ${file.name}，检查无误后点「导入」。`);
  };

  return (
    <div>
      <SectionTitle>数据管理</SectionTitle>

      <div
        className="rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <h3 className="font-display text-lg font-bold">全量导出</h3>
        <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
          把项目、版本、场景、能力、评价、经验、执行单（含任务包快照、状态与分批交付批次）与协同批注、时刻验证收据导出为一份 JSON 备份文件；导入后执行单状态、批次与批注关联不丢。含日志时，导入会把备份日志与既有日志按时间合并追加、不覆盖。
        </p>
        <label className="mt-3 flex min-h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            aria-label="导出时包含操作日志"
            checked={includeLogs}
            onChange={(e) => setIncludeLogs(e.target.checked)}
          />
          含日志（默认开）：备份同时带上操作日志
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <PrimaryButton onClick={() => exp.mutate()} disabled={exp.isPending}>
            生成备份 JSON
          </PrimaryButton>
          {exportJson ? (
            <>
              <GhostButton onClick={() => downloadText("creative-harness-backup.json", exportJson)}>
                下载备份文件
              </GhostButton>
              <GhostButton onClick={async () => setCopied(await copyText(exportJson))}>
                {copied ? "已复制 ✓" : "复制 JSON"}
              </GhostButton>
            </>
          ) : null}
        </div>
        {exportJson ? (
          <pre
            className="font-mono2 mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-md p-3 text-xs"
            style={{ background: "var(--surface2)" }}
          >
            {exportJson}
          </pre>
        ) : null}
      </div>

      <div
        className="mt-4 rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <h3 className="font-display text-lg font-bold">导入备份</h3>
        <p className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
          导入会清空当前全部业务数据并按备份重建，请先导出一份现状备份。操作日志不在清空之列：备份中的日志会按时间合并追加到既有日志。
        </p>
        <div className="mt-3">
          <Field label="选择备份文件（.json）">
            <input
              type="file"
              accept=".json,application/json"
              aria-label="选择备份文件"
              onChange={(e) => void onFile(e.target.files?.[0])}
              className="block w-full text-sm"
            />
          </Field>
        </div>
        <div className="mt-3">
          <Field label="或直接粘贴备份 JSON">
            <TextArea
              aria-label="粘贴备份 JSON"
              rows={6}
              value={importJson}
              onChange={(e) => {
                setImportJson(e.target.value);
                setConfirmImport(false);
              }}
              placeholder='{"format":"creative-harness/export@1", ...}'
            />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!confirmImport ? (
            <PrimaryButton
              disabled={!importJson.trim()}
              onClick={() => setConfirmImport(true)}
            >
              导入…
            </PrimaryButton>
          ) : (
            <>
              <span className="text-sm" style={{ color: "var(--danger)" }}>
                确认覆盖当前全部数据？
              </span>
              <PrimaryButton disabled={imp.isPending} onClick={() => imp.mutate()}>
                确认导入
              </PrimaryButton>
              <GhostButton onClick={() => setConfirmImport(false)}>取消</GhostButton>
            </>
          )}
        </div>
        {msg ? (
          <p className="mt-3 text-sm" style={{ color: "var(--accent)" }}>{msg}</p>
        ) : null}
      </div>
    </div>
  );
}

// ---------- 模块 0：总览（根索引 + 统一注册表） ----------
// 渲染 getIndex 的三层地图：根索引说明 → 原语分组 → 实体指针行。
// 注册表行统一口径：名称 + 一句话 + 状态徽标 + 计数 + 进入入口；只给地图不给全文，
// 细节按每组的 pointer 去对应模块取（渐进式披露）。
//
// 【单页试点 · Material Design 3（material-3）】
// 本模块是全站唯一试用 M3 的页面：令牌取自工作区库内
// design-systems/material-3/DESIGN.md 与 design-tokens.json 的基线浅色方案
// （primary #6750A4 / primaryContainer #EADDFF / secondary #625B71 /
// secondaryContainer #E8DEF8 / tertiary #7D5260 / tertiaryContainer #FFD8E4 /
// error #B3261E / surface #FEF7FF / onSurface #1D1B20 /
// onSurfaceVariant #49454F / surfaceVariant #E7E0EC / outline #79747E /
// outlineVariant #CAC4D0；圆角 shape large 16 / extraLarge 28，本页卡片取 20；
// 字阶 Headline 32/40 · Title Large 22/28 · Title Medium 16/24 ·
// Body 16/24·14/20 · Label 12/16；间距 4dp 倍数，本页走 8/16/24 节奏）。
// 字体 Roboto 优先、无则回退系统无衬线，不引外部字体文件。
// 样式全部作用域在本组件内（M3_ 前缀令牌 + 内联样式），不改共享组件、
// 不改 theme.css，其他模块保持现有深色工作台外观。数据/结构/跳转/计数仍来自 getIndex。

export function App() {
  const [module, setModule] = useState<ModuleKey>(() => workspaceLocation(window.location.search, cachedPreferences().start_page).module);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(() => workspaceLocation(window.location.search).settings);
  const [executionSection, setExecutionSection] = useState<ExecutionSection>(() => workspaceLocation(window.location.search).execution);
  const preferences = useApplyPreferences();
  const main = useRef<HTMLElement>(null);
  const toolDialog = useRef<HTMLDialogElement>(null);
  const [studioTool, setStudioTool] = useState<StudioTool | null>(null);
  const [toolSettingsSection, setToolSettingsSection] = useState<SettingsSection>("general");
  const [mobileMenu, setMobileMenu] = useState(false);
  const initialPage = useRef(new URLSearchParams(window.location.search).has("module"));
  const [openProjectId, setOpenProjectId] = useState<number | null>(() => workspaceLocation(window.location.search).module === "projects" ? projectIdFromSearch(window.location.search) : null);
  const [planProjectId, setPlanProjectId] = useState<number | null>(null);
  const [planFocus, setPlanFocus] = useState<{ anchor: string; nonce: number } | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(() => runIdFromSearch(window.location.search));
  const [runsFocus, setRunsFocus] = useState<{ runId: number; nonce: number } | null>(() => { const id = runIdFromSearch(window.location.search); return id ? { runId: id, nonce: Date.now() } : null; });
  const [reviewPrefill, setReviewPrefill] = useState<{
    project_id: number;
    scene_label: string;
    nonce: number;
  } | null>(null);
  const seededRef = useRef(false);
  const selectRun = useCallback((id: number | null, replace = false) => {
    setSelectedRunId(id);
    const url = new URL(window.location.href);
    if (module !== "runs" && module !== "overview") return;
    if (id) url.searchParams.set("run", String(id)); else url.searchParams.delete("run");
    if (url.search !== window.location.search) window.history[replace ? "replaceState" : "pushState"](null, "", url);
  }, [module]);

  useEffect(() => { if (preferences.data && !initialPage.current) { initialPage.current = true; setModule(preferences.preferences.start_page); } }, [preferences.data, preferences.preferences.start_page]);

  useEffect(() => {
    const url = new URL(window.location.href); url.searchParams.set("module", module);
    const section = module === "settings" ? settingsSection : module === "runs" ? executionSection : "";
    if (section && section !== "general" && section !== "review") url.searchParams.set("section", section); else url.searchParams.delete("section");
    if ((module === "runs" || module === "overview") && selectedRunId) url.searchParams.set("run", String(selectedRunId)); else url.searchParams.delete("run");
    if (module === "projects") {
      if (openProjectId) url.searchParams.set("project", String(openProjectId));
      else url.searchParams.delete("project");
    }
    window.history.replaceState(null, "", url);
    const title = module === "settings" && settingsSection !== "general" ? SETTINGS_SECTIONS.find((item) => item.key === settingsSection)?.label
      : module === "runs" && executionSection !== "review" ? EXECUTION_SECTIONS.find((item) => item.key === executionSection)?.label : MODULES.find((item) => item.key === module)?.label;
    document.title = `${title ?? "总览"} · 导演台`;
  }, [module, settingsSection, executionSection, selectedRunId, openProjectId]);

  useEffect(() => { const onPopState = () => { const location = workspaceLocation(window.location.search, cachedPreferences().start_page); const runId = runIdFromSearch(window.location.search); setModule(location.module); setSettingsSection(location.settings); setExecutionSection(location.execution); setSelectedRunId(runId); setRunsFocus(runId ? { runId, nonce: Date.now() } : null); if (location.module === "projects") setOpenProjectId(projectIdFromSearch(window.location.search)); setStudioTool(null); }; window.addEventListener("popstate", onPopState); return () => window.removeEventListener("popstate", onPopState); }, []);

  const openSettings = (section: SettingsSection) => { const next = sectionUrl("settings", section); if (`${window.location.search}` !== next) window.history.pushState(null, "", next); setSettingsSection(section); setModule("settings"); };
  const openExecution = (section: ExecutionSection, runId = selectedRunId) => { const next = sectionUrl("runs", section, runId); if (`${window.location.search}` !== next) window.history.pushState(null, "", next); setExecutionSection(section); setSelectedRunId(runId); setModule("runs"); };

  useEffect(() => {
    if (seededRef.current) return;
    seededRef.current = true;
    void api.seedPresets({}).catch(() => undefined);
  }, []);

  const openPlan = (id: number) => {
    setPlanProjectId(id);
    setModule("plan");
  };

  // 下一步建议一键跳转：plan 带锚点（scenes/taskpack/recipes3d），reviews/runs 直达模块
  const handleSuggest = (projectId: number, s: Suggestion) => {
    if (s.target_module === "plan") {
      setPlanProjectId(projectId);
      setPlanFocus({ anchor: s.target_anchor || "scenes", nonce: Date.now() });
      setModule("plan");
    } else if (s.target_module === "reviews") {
      openExecution("evaluation");
    } else {
      // runs：anchor 为 run-<id> 时定位到对应执行单卡片
      const m = /^run-(\d+)$/.exec(s.target_anchor || "");
      const id = m ? Number(m[1]) : selectedRunId;
      if (id) setRunsFocus({ runId: id, nonce: Date.now() });
      openExecution("review", id);
    }
  };

  const toolTitles: Record<StudioTool, string> = { plan: "视觉规划", design: "设计空间", evaluation: "评价与复盘", compare: "方案对比", capabilities: "能力库", settings: "工作台设置" };
  const openStudioTool = (tool: StudioTool, projectId?: number) => { if (projectId) { setPlanProjectId(projectId); if (tool === "evaluation") setReviewPrefill({ project_id: projectId, scene_label: "", nonce: Date.now() }); } if (tool === "settings") setToolSettingsSection("general"); setStudioTool(tool); };
  const closeStudioTool = () => { setStudioTool(null); if (executionSection !== "review") setExecutionSection("review"); };
  useEffect(() => {
    setStudioTool(module === "runs" && executionSection !== "review" ? executionSection : null);
  }, [module, executionSection]);
  useEffect(() => {
    const dialog = toolDialog.current;
    if (studioTool && dialog && !dialog.open) dialog.showModal();
    if (!studioTool && dialog?.open) dialog.close();
  }, [studioTool]);
  const navigateModule = (key: ModuleKey) => {
    if (key === "runs") openExecution("review");
    else if (key === "settings") openSettings("general");
    else { const next = `?module=${key}${key === "overview" && selectedRunId ? `&run=${selectedRunId}` : ""}`; if (location.search !== next) history.pushState(null, "", next); setModule(key); }
    setMobileMenu(false);
    requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
  };

  return (
    <div className="min-h-screen" style={{ background: "var(--bg)", color: "var(--text)" }}>
      <a className="skip-link" href="#app-main">跳到内容</a>
      <div className={`app-shell is-workbench ${module === "runs" ? "is-studio" : ""}`}>
        {/* 左侧导航（手机上转为顶部换行网格，不横滑） */}
        <nav
          aria-label="导演台模块"
          className="app-navigation"
        >
          <div className="app-brand">
            <p className="font-display text-xl font-black tracking-wide">
              导演台
            </p>
            <p className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>CODEX · LOCAL</p>
            <button type="button" className="app-menu-toggle" aria-expanded={mobileMenu} aria-controls="app-module-menu" onClick={() => setMobileMenu((value) => !value)}>{mobileMenu ? "收起导航" : "导航"}</button>
          </div>
          <div id="app-module-menu" className="app-nav-links" data-open={mobileMenu}>
            {PRIMARY_NAVIGATION.map((m) => {
              const active = m.modules.some(key => key === module);
              return (
                <button
                  key={m.key}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => { navigateModule(m.key); requestAnimationFrame(() => main.current?.focus()); }}
                  className="app-nav-item"
                >
                  <span className="app-nav-label">
                    {m.label}
                  </span>
                  <span
                    className="app-nav-description"
                    style={{ color: "var(--dim)" }}
                  >
                    {m.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        <main ref={main} id="app-main" tabIndex={-1} className="app-content">
          {module === "overview" || module === "runs" ? <ModuleNavigation label="工作台视图" items={[{ key: "runs", label: "预览与标注" }, { key: "overview", label: "AI 执行进度" }]} active={module} runId={selectedRunId} onSelect={navigateModule} /> : null}
          {(["projects", "plan", "design", "capabilities", "lessons"] as ModuleKey[]).includes(module) ? <ModuleNavigation label="项目子选项" items={[{key:"projects",label:"创作项目"},{key:"plan",label:"视觉规划"},{key:"design",label:"设计空间"},{key:"capabilities",label:"能力与资料"},{key:"lessons",label:"经验沉淀"}]} active={module} onSelect={navigateModule} /> : null}
          {module === "overview" ? (
            <OverviewDashboard runId={selectedRunId} onSelectRun={selectRun} onNavigate={navigateModule} onProject={(id) => { setOpenProjectId(id); navigateModule("projects"); }} onRun={(id) => { setRunsFocus({runId:id,nonce:Date.now()}); openExecution("review", id); }} />
          ) : null}
          {module === "projects" ? (
            <ProjectsModule
              openId={openProjectId}
              setOpenId={setOpenProjectId}
              onOpenPlan={openPlan}
              onSuggest={handleSuggest}
            />
          ) : null}
          {module === "plan" ? (
            <PlanModule
              projectId={planProjectId}
              setProjectId={setPlanProjectId}
              focus={planFocus}
            />
          ) : null}
          {module === "runs" || module === "overview" ? <div className="execution-page workbench-review-view" data-active={module === "runs"} inert={module !== "runs"} aria-hidden={module !== "runs"}>
            <h1 className="sr-only">执行与审片工作台</h1>
            <RunsModule focus={runsFocus} embedded runId={selectedRunId} onSelectRun={selectRun} visible={module === "runs"} onTool={openStudioTool} />
          </div> : null}
          {module === "capabilities" ? <CapabilitiesModule openResources={["design", "openmotion"].includes(new URLSearchParams(window.location.search).get("resource") ?? "")} /> : null}
          {module === "design" ? <Suspense fallback={<p role="status">正在打开设计空间…</p>}><DesignSpace /></Suspense> : null}
          {module === "lessons" ? <LessonsModule /> : null}
          {module === "settings" ? <div className="settings-page">
            <header className="page-heading"><span className="page-eyebrow">PREFERENCES</span><h1>设置</h1><p>工作台偏好、数据管理与运行记录。</p></header>
            <SectionNavigation module="settings" label="设置子选项" items={SETTINGS_SECTIONS} active={settingsSection} onSelect={openSettings} />
            {settingsSection === "general" ? <SettingsModule embedded onData={() => openSettings("data")} onLogs={() => openSettings("logs")} /> : settingsSection === "data" ? <DataModule /> : <LogsModule />}
          </div> : null}
        </main>
        <dialog className="studio-tool-dialog" ref={toolDialog} aria-labelledby="studio-tool-title" onClose={closeStudioTool}>
          <header><div><span>WORKSPACE TOOL</span><h2 id="studio-tool-title">{studioTool ? toolTitles[studioTool] : "工作台工具"}</h2></div><form method="dialog"><button type="submit" autoFocus>返回审片 ×</button></form></header>
          <div className="studio-tool-content">
            {studioTool === "plan" ? <PlanModule projectId={planProjectId} setProjectId={setPlanProjectId} /> : null}
            {studioTool === "design" ? <Suspense fallback={<p role="status">正在打开设计空间…</p>}><DesignSpace projectId={planProjectId} runId={selectedRunId} /></Suspense> : null}
            {studioTool === "evaluation" ? <ReviewsModule prefill={reviewPrefill} /> : null}
            {studioTool === "compare" ? <ComparisonsModule projectId={planProjectId} onWriteReview={(projectId, sceneLabel) => { setReviewPrefill({ project_id: projectId, scene_label: sceneLabel, nonce: Date.now() }); setStudioTool("evaluation"); }} /> : null}
            {studioTool === "capabilities" ? <CapabilitiesModule /> : null}
            {studioTool === "settings" ? <><SectionNavigation module="settings" label="工具窗口设置子选项" items={SETTINGS_SECTIONS} active={toolSettingsSection} onSelect={setToolSettingsSection} />{toolSettingsSection === "general" ? <SettingsModule embedded onData={() => setToolSettingsSection("data")} onLogs={() => setToolSettingsSection("logs")} /> : toolSettingsSection === "data" ? <DataModule /> : <LogsModule />}</> : null}
          </div>
        </dialog>
      </div>
    </div>
  );
}
