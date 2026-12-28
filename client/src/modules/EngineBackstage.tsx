import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { apiFetch } from "../control-auth";
import { EmptyNote, RUN_STATUS_LABEL, type RunStatus } from "../app/shared";

const LogsModule = lazy(() => import("./LogsModule").then(module => ({ default: module.LogsModule })));

type EngineView = "runs" | "queues" | "guides" | "diagnostics";

export function EngineBackstage({ view, projectId }: { view: EngineView; projectId: number | null }) {
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api.listProjects({}) });
  const runs = useQuery({
    queryKey: ["runs", "engine", projectId],
    queryFn: () => api.listRuns(projectId ? { project_id: projectId, view: "recent" } : { view: "recent" }),
  });
  const guides = useQuery({
    queryKey: ["guides", "engine"],
    queryFn: () => api.listGuides({ query: "" }),
    enabled: view === "guides",
  });
  const health = useQuery({
    queryKey: ["local-health"],
    queryFn: async () => {
      const response = await apiFetch("/api/health");
      if (!response.ok) throw new Error("本地服务状态读取失败");
      return response.json() as Promise<{ status: string; port: number }>;
    },
    enabled: view === "diagnostics",
  });
  const runList = runs.data?.runs ?? [];
  const queued = runList.filter(run => run.status === "pending" || run.status === "claimed" || run.status === "running");

  if (view === "diagnostics") {
    return (
      <div className="engine-backstage">
        <header className="page-heading"><h1>诊断</h1></header>
        <p role="status">本地服务：{health.data?.status ?? (health.isPending ? "读取中…" : "未知")}{health.data ? ` · 端口 ${health.data.port}` : ""}</p>
        <Suspense fallback={<p role="status">正在打开日志…</p>}><LogsModule /></Suspense>
      </div>
    );
  }

  if (view === "guides") {
    const items = guides.data?.guides ?? [];
    return (
      <div className="engine-backstage">
        <header className="page-heading"><h1>指引与资料推送</h1></header>
        <p>这里查看后台指南目录。资源推送仍按执行单上下文增量送达，不会改写已冻结任务包。</p>
        {guides.isPending ? <p role="status">正在读取指南…</p> : null}
        {items.length ? <ul className="engine-guide-list">{items.slice(0, 40).map(guide => (
          <li key={guide.id}><strong>{guide.title}</strong><span>{guide.summary}</span></li>
        ))}</ul> : !guides.isPending ? <EmptyNote>还没有可展示的指南。</EmptyNote> : null}
      </div>
    );
  }

  const rows = view === "queues" ? queued : runList;
  return (
    <div className="engine-backstage">
      <header className="page-heading"><h1>{view === "queues" ? "Agent 队列" : "执行单"}</h1></header>
      <p>{view === "queues" ? "待领取、进行中和等待确认的任务。" : "按项目查看 AI 执行进度。审片请回到创作前台。"}</p>
      {projects.data ? <p>项目数 {projects.data.projects.length}</p> : null}
      {runs.isPending ? <p role="status">正在读取执行单…</p> : null}
      {rows.length ? <ul className="engine-run-list">{rows.map(run => (
        <li key={run.id}>
          <a href={`?module=runs&run=${run.id}&project=${run.project_id}`}>#{run.id} {run.title}</a>
          <span>{RUN_STATUS_LABEL[run.status as RunStatus] ?? run.status}</span>
        </li>
      ))}</ul> : !runs.isPending ? <EmptyNote>{view === "queues" ? "当前没有排队中的任务。" : "还没有执行单。"}</EmptyNote> : null}
    </div>
  );
}
