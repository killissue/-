import { CreationLabel } from "../CreationLabel";
import { ReverseEngineering } from "./projects/ReverseEngineering";
import type { SketchTimelineOpen } from "../../../shared/design-sketch";
import type { HumanTaskFocus } from "../../../shared/human-tasks";
// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { api } from "../api";
import { RECENT_RUN_PICKER_LIMIT } from "../../../shared/execution";
import { EmptyNote, Field, type Project, type Run, RUN_STATUS_LABEL, type RunStatus, SectionTitle, Select, useInvalidate } from "../app/shared";
import { type StudioTool } from "../review/ReviewWorkspace";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RunCard } from "./runs/RunCard";
import { RunReceipts } from "./runs/RunReceipts";

// 兼容原导出：RunCollab、RunCard 与批次覆盖工具已迁到 ./runs/
export { batchCoverageBadge, type CheckRowForm, coverageInfo, RunCollab } from "./runs/RunCollab";
export { RunCard } from "./runs/RunCard";

function closeFilters(select: HTMLSelectElement) {
  const filter = select.closest("details");
  if (!filter) return;
  filter.open = false;
  filter.querySelector("summary")?.focus({ preventScroll: true });
}

export function RunsModule({
  focus, humanFocus, embedded = false, onTool, projectId, projects, loadingProject, projectError, onSelectProject, runId, onSelectRun, visible = true,
}: {
  humanFocus?: HumanTaskFocus | null;
  focus?: { runId: number; nonce: number } | null; embedded?: boolean;
  onTool?: (tool: StudioTool, projectId?: number, initialFrame?: number, runId?: number, timelineOpen?: SketchTimelineOpen, reviewAt?: { scene_label: string; moment: string }) => void;
  projectId: number | null; projects: Project[]; loadingProject: boolean; projectError: boolean;
  onSelectProject: (id: number) => void;
  runId: number | null; onSelectRun: (id: number | null, replace?: boolean) => void; visible?: boolean;
}) {
  const [statusFilter, setStatusFilter] = useState<RunStatus | "all">("all");
  const [actionHost, setActionHost] = useState<HTMLDivElement | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Run | null>(null);
  const selectorRow = useRef<HTMLDivElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const deleteTitle = useId();
  const deleteDescription = useId();
  const queryClient = useQueryClient();
  const invalidate = useInvalidate();
  const runsKey = ["runs", "recent", projectId, statusFilter] as const;
  const runs = useQuery({
    queryKey: runsKey,
    queryFn: projectId === null ? skipToken : () =>
      api.listRuns({
        project_id: projectId,
        view: "recent",
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      }),
    enabled: visible,
    gcTime: 0,
  });
  const runList: Run[] = runs.data?.runs ?? [];
  const recentRuns = runList.slice(0, RECENT_RUN_PICKER_LIMIT);
  const pick = runId === null ? undefined : runList.find(run => run.id === runId);
  const historicalRunId = runId !== null && !pick && !!runs.data && projectId !== null ? runId : null;
  const historic = useQuery({
    queryKey: ["runs", "by-id", historicalRunId],
    queryFn: historicalRunId === null ? skipToken : () => api.listRuns({ run_id: historicalRunId }),
    enabled: visible,
    gcTime: 0,
  });
  const historicRun = historic.data?.runs[0];
  const reverse=projects.find(p=>p.id===projectId)?.project_mode==="reverse";
  const reference=reverse && runId===null;
  const activeRun = reference ? undefined : runId !== null
    ? pick ?? (historicRun?.project_id === projectId && (statusFilter === "all" || historicRun.status === statusFilter) ? historicRun : undefined)
    : recentRuns.find(run => run.purpose === "production") ?? recentRuns[0];
  const loading = loadingProject || (projectId !== null && runs.isPending) || (historicalRunId !== null && historic.isPending);
  const failed = projectError || runs.isError || historic.isError;
  const deleteRun = useMutation({
    mutationFn: (target: Run) => api.deleteRun({ id: target.id }),
    onSuccess: (_, target) => {
      if (projectId === target.project_id) {
        const cached = queryClient.getQueryData<typeof runs.data>(runsKey);
        const remaining = (cached?.runs ?? runList).filter(run => run.id !== target.id);
        if (cached) queryClient.setQueryData(runsKey, { ...cached, runs: remaining });
        if (visible && (!runId || runId === target.id)) {
          const recentRemaining = remaining.slice(0, RECENT_RUN_PICKER_LIMIT);
          const next = recentRemaining.find(run => run.purpose === "production") ?? recentRemaining[0];
          onSelectRun(next?.id ?? null, true);
          requestAnimationFrame(() => selectorRow.current?.querySelector<HTMLSelectElement>(
            next ? ".runs-current-picker select" : ".runs-project-picker select",
          )?.focus({ preventScroll: true }));
        }
      }
      deleteDialog.current?.close();
      invalidate();
    },
  });

  function requestDelete() {
    if (!activeRun || deleteRun.isPending) return;
    deleteRun.reset();
    setDeleteTarget(activeRun);
    deleteDialog.current?.showModal();
  }

  useEffect(() => { setStatusFilter("all"); }, [focus]);
  useEffect(() => { if (visible && !loadingProject && !runs.isPending && !runId && activeRun) onSelectRun(activeRun.id, true); }, [visible, loadingProject, runs.isPending, runId, activeRun?.id, onSelectRun]);
  useEffect(() => { if (!visible) deleteDialog.current?.close(); }, [visible]);

  return (
    <div className="runs-module">
      {visible && actionHost && onTool && projectId && !loading && !activeRun && !reference ? createPortal(
        <button type="button" className="app-button" aria-haspopup="dialog"
          onClick={() => onTool("sketch", projectId)}><CreationLabel target="sketch">设计画布</CreationLabel></button>,
        actionHost,
      ) : null}
      {!embedded ? <SectionTitle>执行与审片</SectionTitle> : null}
      <p className="runs-intro mb-5 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        先查看交付画面，在具体帧或画面位置留下批注。新批次回应后可并排对照、继续跟进并确认结果。执行操作与画面时刻验证记录可从右上角打开。
      </p>

      <div className="runs-selector-row" ref={selectorRow}>
        <label className="runs-project-picker"><span>当前项目</span>
          <Select value={projectId ?? ""} disabled={loadingProject || !projects.length}
            onChange={event => { setStatusFilter("all"); onSelectProject(Number(event.target.value)); }}>
            {!projectId || !projects.length ? <option value="">{loadingProject ? "读取项目…" : "暂无项目"}</option> : null}
            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </Select>
        </label>
        {(!reference || runList.length>0) && <div className="runs-current-picker">
          <label><span>{reverse?"审片来源":"执行单"}</span>
            <Select aria-label="当前审片执行单" value={activeRun?.id ?? ""} disabled={!reverse && !runList.length}
              onChange={event => onSelectRun(event.target.value ? Number(event.target.value) : null)}>
              {reverse && <option value="">参考原片 · 逆向</option>}
              {!reverse && !activeRun ? <option value="" disabled>{loading ? "读取执行单…" : runList.length ? "选择执行单" : "暂无执行单"}</option> : null}
              {activeRun && !recentRuns.some(run => run.id === activeRun.id) ? <option hidden value={activeRun.id}>{activeRun.title}（历史）</option> : null}
              {recentRuns.map(run => <option key={run.id} value={run.id}>{run.title}</option>)}
            </Select>
          </label>
          {activeRun && <button type="button" className="app-button is-danger runs-delete"
            aria-label={`删除执行单 #${activeRun.id}`} aria-haspopup="dialog" title="删除当前执行单" onClick={requestDelete}>×</button>}
        </div>}
        {!reference && embedded && visible ? <a className="app-button review-mailbox-link" href="/?module=mailbox">批注信箱</a> : null}
        {!reference && <details className="runs-filter"><summary>筛选{statusFilter !== "all" ? " · 已应用" : ""}</summary>
          <div className="runs-filter-options">
        <Field label="按状态筛选">
          <Select
            aria-label="执行单按状态筛选"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value as RunStatus | "all"); onSelectRun(null, true); closeFilters(e.currentTarget); }}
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
        </details>}
        <div className="workbench-topbar workbench-actions" ref={setActionHost} hidden={!visible} />
      </div>

      <dialog ref={deleteDialog} className="studio-tool-dialog run-delete-dialog" aria-labelledby={deleteTitle}
        aria-describedby={deleteDescription} onClose={event => { if (!event.currentTarget.open) setDeleteTarget(null); }}
        onCancel={event => { if (deleteRun.isPending) event.preventDefault(); }}>
        <header><h1 id={deleteTitle}>删除执行单</h1></header>
        <div className="studio-tool-content">
          <p><strong>#{deleteTarget?.id} · {deleteTarget?.title}</strong></p>
          <p id={deleteDescription}>执行单及其批注将被删除。所属项目和视频文件会保留。</p>
          {deleteRun.isError && <p role="alert">删除失败。{deleteRun.error.message}</p>}
          <form method="dialog" className="run-delete-actions">
            <button type="submit" className="app-button" autoFocus disabled={deleteRun.isPending}>取消</button>
            <button type="button" className="app-button is-danger" disabled={!deleteTarget || deleteRun.isPending}
              onClick={() => { if (deleteTarget) deleteRun.mutate(deleteTarget); }}>
              {deleteRun.isPending ? "正在删除…" : "确认删除执行单"}
            </button>
          </form>
        </div>
      </dialog>

      {focus && runList.some((r) => r.id === focus.runId) ? (
        <p className="runs-focus-note mb-3 text-sm" style={{ color: "var(--accent)" }}>
          已定位到建议指向的执行单 #{focus.runId}（见下方卡片的协同批注区）。
        </p>
      ) : null}

      {reference && projectId ? (
        <div className="runs-active">
          <div className="run-editor-card"><ReverseEngineering key={projectId} projectId={projectId} visible={visible} actionHost={actionHost}/></div>
        </div>
      ) : failed ? (
        <p role="alert">读取项目执行单失败，请刷新重试。</p>
      ) : loading ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : runList.length === 0 ? (
        <EmptyNote>
          {!projectId ? "还没有项目。请先到「项目」创建项目。"
            : statusFilter !== "all" ? "当前项目没有符合该状态的执行单。"
              : "当前项目还没有制作任务。可在「视觉规划」点击「创建制作任务」。"}
        </EmptyNote>
      ) : (
        <div className="runs-active">
          {activeRun ? <RunCard key={activeRun.id} humanFocus={humanFocus?.task.run_id === activeRun.id ? humanFocus : null} run={activeRun} visible={visible} onTool={onTool} onDelete={requestDelete} actionHost={actionHost} /> : <EmptyNote>执行单 #{runId} 不存在或已被筛选隐藏。<button type="button" className="app-button" onClick={() => onSelectRun(null, true)}>查看当前列表</button></EmptyNote>}
        </div>
      )}

      {!reference && !activeRun && projectId ? <details className="runs-receipts"><summary>画面时刻验证记录</summary><RunReceipts key={projectId} projectId={projectId} /></details> : null}
    </div>
  );
}
