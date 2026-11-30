import type { SketchTimelineOpen } from "../../../shared/design-sketch";
import type { HumanTaskFocus } from "../../../shared/human-tasks";
// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { api } from "../api";
import { EmptyNote, Field, type Project, type Run, RUN_STATUS_LABEL, type RunStatus, SectionTitle, Select } from "../app/shared";
import { type StudioTool } from "../review/ReviewWorkspace";
import { useQuery } from "@tanstack/react-query";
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
  focus, humanFocus, embedded = false, onTool, runId, onSelectRun, visible = true,
}: {
  humanFocus?: HumanTaskFocus | null;
  focus?: { runId: number; nonce: number } | null; embedded?: boolean;
  onTool?: (tool: StudioTool, projectId?: number, initialFrame?: number, runId?: number, timelineOpen?: SketchTimelineOpen) => void;
  runId: number | null; onSelectRun: (id: number | null, replace?: boolean) => void; visible?: boolean;
}) {
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  const projectList: Project[] = projects.data?.projects ?? [];
  const [projectFilter, setProjectFilter] = useState<number | "all">("all");
  const [statusFilter, setStatusFilter] = useState<RunStatus | "all">("all");
  const [actionHost, setActionHost] = useState<HTMLDivElement | null>(null);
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

  return (
    <div className="runs-module">
      {visible && actionHost && onTool && !runs.isPending && !activeRun ? createPortal(
        <button type="button" className="app-button" aria-haspopup="dialog"
          onClick={() => onTool("sketch", projectFilter === "all" ? undefined : projectFilter)}>设计画布</button>,
        actionHost,
      ) : null}
      {!embedded ? <SectionTitle>执行与审片</SectionTitle> : null}
      <p className="runs-intro mb-5 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        先查看交付画面，在具体帧或画面位置留下批注。新批次回应后可并排对照、继续跟进并确认结果。执行操作与验证收据可从右上角打开。
      </p>

      <div className="runs-selector-row">
        <label className="runs-current-picker"><span>执行单</span><Select aria-label="当前审片执行单" value={activeRun?.id ?? ""} onChange={event => onSelectRun(Number(event.target.value))}>{!activeRun ? <option value="">选择执行单</option> : null}{runList.map(run => <option key={run.id} value={run.id}>{run.title}</option>)}</Select></label>
        <details className="runs-filter"><summary>筛选{projectFilter !== "all" || statusFilter !== "all" ? " · 已应用" : ""}</summary>
          <div className="runs-filter-options">
        <Field label="按项目筛选">
          <Select
            aria-label="执行单按项目筛选"
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(
                e.target.value === "all" ? "all" : Number(e.target.value),
              ); onSelectRun(null, true);
              closeFilters(e.currentTarget);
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

      {runs.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : runList.length === 0 ? (
        <EmptyNote>
          还没有执行单。去「视觉规划」选一个项目，点「生成执行单」，它的任务包快照会出现在这里等待领取。
        </EmptyNote>
      ) : (
        <div className="runs-active">
          {activeRun ? <RunCard key={activeRun.id} humanFocus={humanFocus?.task.run_id === activeRun.id ? humanFocus : null} run={activeRun} visible={visible} onTool={onTool} actionHost={actionHost} /> : <EmptyNote>执行单 #{runId} 不存在或已被筛选隐藏。<button type="button" className="app-button" onClick={() => onSelectRun(null, true)}>查看当前列表</button></EmptyNote>}
        </div>
      )}

      {!activeRun && projectList.length ? <details className="runs-receipts"><summary>验证收据</summary><RunReceipts /></details> : null}
    </div>
  );
}
