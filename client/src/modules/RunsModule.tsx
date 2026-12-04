import type { SketchTimelineOpen } from "../../../shared/design-sketch";
import type { HumanTaskFocus } from "../../../shared/human-tasks";
// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { api } from "../api";
import { EmptyNote, Field, type Project, type Run, RUN_STATUS_LABEL, type RunStatus, SectionTitle, Select } from "../app/shared";
import { type StudioTool } from "../review/ReviewWorkspace";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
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
  onTool?: (tool: StudioTool, projectId?: number, initialFrame?: number, runId?: number, timelineOpen?: SketchTimelineOpen) => void;
  projectId: number | null; projects: Project[]; loadingProject: boolean; projectError: boolean;
  onSelectProject: (id: number) => void;
  runId: number | null; onSelectRun: (id: number | null, replace?: boolean) => void; visible?: boolean;
}) {
  const [statusFilter, setStatusFilter] = useState<RunStatus | "all">("all");
  const [actionHost, setActionHost] = useState<HTMLDivElement | null>(null);
  const runs = useQuery({
    queryKey: ["runs", projectId, statusFilter],
    queryFn: projectId === null ? skipToken : () =>
      api.listRuns({
        project_id: projectId,
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      }),
    enabled: visible,
  });
  const runList: Run[] = runs.data?.runs ?? [];
  const activeRun = runId ? runList.find(run => run.id === runId) : runList.find(run=>run.purpose==="production") ?? runList[0];
  const loading = loadingProject || (projectId !== null && runs.isPending);
  const failed = projectError || runs.isError;
  useEffect(() => { setStatusFilter("all"); }, [focus]);
  useEffect(() => { if (visible && !runs.isPending && !runId && activeRun) onSelectRun(activeRun.id, true); }, [visible, runs.isPending, runId, activeRun?.id, onSelectRun]);

  return (
    <div className="runs-module">
      {visible && actionHost && onTool && projectId && !loading && !activeRun ? createPortal(
        <button type="button" className="app-button" aria-haspopup="dialog"
          onClick={() => onTool("sketch", projectId)}>设计画布</button>,
        actionHost,
      ) : null}
      {!embedded ? <SectionTitle>执行与审片</SectionTitle> : null}
      <p className="runs-intro mb-5 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        先查看交付画面，在具体帧或画面位置留下批注。新批次回应后可并排对照、继续跟进并确认结果。执行操作与画面时刻验证记录可从右上角打开。
      </p>

      <div className="runs-selector-row">
        <label className="runs-project-picker"><span>当前项目</span>
          <Select value={projectId ?? ""} disabled={loadingProject || !projects.length}
            onChange={event => { setStatusFilter("all"); onSelectProject(Number(event.target.value)); }}>
            {!projectId || !projects.length ? <option value="">{loadingProject ? "读取项目…" : "暂无项目"}</option> : null}
            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </Select>
        </label>
        <label className="runs-current-picker"><span>执行单</span>
          <Select aria-label="当前审片执行单" value={activeRun?.id ?? ""} disabled={!runList.length}
            onChange={event => onSelectRun(Number(event.target.value))}>
            {!activeRun ? <option value="" disabled>{loading ? "读取执行单…" : runList.length ? "选择执行单" : "暂无执行单"}</option> : null}
            {runList.map(run => <option key={run.id} value={run.id}>{run.title}</option>)}
          </Select>
        </label>
        {embedded && visible ? <a className="app-button review-mailbox-link" href="/?module=mailbox">批注信箱</a> : null}
        <details className="runs-filter"><summary>筛选{statusFilter !== "all" ? " · 已应用" : ""}</summary>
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
        </details>
        <div className="workbench-topbar workbench-actions" ref={setActionHost} hidden={!visible} />
      </div>

      {focus && runList.some((r) => r.id === focus.runId) ? (
        <p className="runs-focus-note mb-3 text-sm" style={{ color: "var(--accent)" }}>
          已定位到建议指向的执行单 #{focus.runId}（见下方卡片的协同批注区）。
        </p>
      ) : null}

      {failed ? (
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
          {activeRun ? <RunCard key={activeRun.id} humanFocus={humanFocus?.task.run_id === activeRun.id ? humanFocus : null} run={activeRun} visible={visible} onTool={onTool} actionHost={actionHost} /> : <EmptyNote>执行单 #{runId} 不存在或已被筛选隐藏。<button type="button" className="app-button" onClick={() => onSelectRun(null, true)}>查看当前列表</button></EmptyNote>}
        </div>
      )}

      {!activeRun && projectId ? <details className="runs-receipts"><summary>画面时刻验证记录</summary><RunReceipts key={projectId} projectId={projectId} /></details> : null}
    </div>
  );
}
