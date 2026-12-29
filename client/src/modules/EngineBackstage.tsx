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
    enabled: view==="runs" || view==="queues",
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
        <p>资源按执行单上下文推送，已冻结的任务包保持不变。</p>
        {guides.isError && <p role="alert">指南加载失败 <button onClick={()=>void guides.refetch()}>重试</button></p>}
        {guides.isPending ? <p role="status">正在读取指南…</p> : null}
        {items.length ? <ul className="engine-guide-list">{items.map(guide => (
          <li key={guide.id}><strong>{guide.title}</strong><span>{guide.summary}</span></li>
        ))}</ul> : guides.isSuccess ? <EmptyNote>还没有可展示的指南。</EmptyNote> : null}
      </div>
    );
  }

  const project=projects.data?.projects.find(item=>item.id===projectId);
  const rows = view === "queues" ? queued : runList;
  return (
    <div className="engine-backstage">
      <header className="page-heading"><h1>{view === "queues" ? "Agent 队列" : "执行单"}</h1></header>
      <p>{view === "queues" ? "待领取、进行中和等待确认的任务。" : "选择执行单，打开审片与批注。"}</p>
      {projects.data ? <div className="engine-context"><strong>{project?.name ?? "全部项目"}</strong><span>{rows.length} 条任务 · 共 {projects.data.projects.length} 个项目</span></div> : null}
      {runs.isError && <p role="alert">执行单加载失败 <button onClick={()=>void runs.refetch()}>重试</button></p>}
      {runs.isPending ? <p role="status">正在读取执行单…</p> : null}
      {rows.length ? <ul className="engine-run-list">{rows.map(run => (
        <li key={run.id}>
          <a href={`?module=runs&run=${run.id}&project=${run.project_id}`}>#{run.id} {run.title}</a>
          <span>{RUN_STATUS_LABEL[run.status as RunStatus] ?? run.status}</span>
        </li>
      ))}</ul> : runs.isSuccess ? <EmptyNote>{view === "queues" ? "当前没有排队中的任务。" : "还没有执行单。"}</EmptyNote> : null}
    </div>
  );
}
