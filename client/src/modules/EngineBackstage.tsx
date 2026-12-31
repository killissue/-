import { lazy, Suspense, useState } from "react";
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

  if (view === "guides") return <GuideCenter key={projectId} initial={projectId} projects={projects.data?.projects ?? []} />;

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

const feedback = {pending:"待反馈",used:"已采用",reference:"已参考",skipped:"已跳过",unreported:"未反馈"};
function GuideCenter({initial,projects}:{initial:number|null;projects:{id:number;name:string}[]}) {
  const [project,setProject] = useState(initial);
  const [picked,setPicked] = useState<number|null>(null);
  const [library,setLibrary] = useState(false);
  const [query,setQuery] = useState("");
  const [filter,setFilter] = useState("");
  const runs = useQuery({
    queryKey:["runs","guidance",project],
    queryFn:()=>api.listRuns({...(project && {project_id:project}),view:"recent"}),
    enabled:!library, refetchInterval:library ? false : 30000,
  });
  const rows = runs.data?.runs ?? [];
  const run = rows.find(r=>r.id===picked) ?? rows[0];
  const closed = run?.status==="done" || run?.status==="failed";
  const brief = useQuery({
    queryKey:["runs","guide-brief",project,run?.id,run?.updated_at],
    queryFn:()=>api.getRunBrief({run_id:run!.id,include_push_history:true,...(!closed && {auto_guidance:true})}),
    enabled:!!run && !library, refetchInterval:closed || library ? false : 15000,
  });
  const guides = useQuery({
    queryKey:["guides","engine",query.trim()],
    queryFn:()=>api.listGuides({query:query.trim()}), enabled:library,
  });
  const current = brief.data?.resource_push ?? [];
  const history = brief.data?.push_history ?? [];
  const visible = history.filter(item=>!filter || item.state===filter);
  const fetching = library ? guides.isFetching : runs.isFetching || brief.isFetching;
  const refresh = () => {
    if (library) void guides.refetch();
    else { void runs.refetch(); if (run) void brief.refetch(); }
  };
  return <div className="engine-backstage">
    <header className="page-heading"><h1>指引与资料推送</h1></header>
    <div className="flex flex-wrap items-center gap-2">
      <button className="app-button" aria-pressed={!library} onClick={()=>setLibrary(false)}>执行单推送</button>
      <button className="app-button" aria-pressed={library} onClick={()=>setLibrary(true)}>全部指南</button>
      <button className="app-button ml-auto" disabled={fetching} onClick={refresh}>{fetching?"刷新中…":"刷新"}</button>
    </div>
    {library ? <>
      <div className="engine-context">
        <input type="search" aria-label="搜索指南" placeholder="搜索标题、分类或摘要" value={query} onChange={e=>setQuery(e.target.value)} />
        {guides.data && <span role="status">匹配 {guides.data.guides.length} / {guides.data.total} 篇</span>}
      </div>
      {guides.isError ? <p role="alert">指南读取失败，请刷新重试。</p> : guides.isPending ? <p role="status">正在读取指南…</p> :
        guides.data.guides.length ? <ul className="engine-guide-list">{guides.data.guides.map(g=>
          <li key={g.id}><strong>{g.title}</strong><span>{g.summary}</span></li>)}</ul> : <EmptyNote>没有匹配的指南。</EmptyNote>}
    </> : <>
      <div className="engine-context guide-picker">
        <select aria-label="推送项目" value={project??""} onChange={e=>{setProject(Number(e.target.value)||null);setPicked(null);setFilter("")}}>
          <option value="">全部项目</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {run && <select aria-label="最近五张执行单" value={picked===run.id?picked:""} onChange={e=>{setPicked(Number(e.target.value)||null);setFilter("")}}>
          <option value="">跟随最新执行单</option>{rows.map(r=><option key={r.id} value={r.id}>{r.title}</option>)}
        </select>}
      </div>
      {runs.isError || (run && brief.isError) ? <p role="alert">推送读取失败，请刷新重试。</p> :
       runs.isPending || (run && brief.isPending) ? <p role="status">正在读取执行单…</p> :
       !run ? <EmptyNote>还没有执行单。可在「全部指南」查阅资料。</EmptyNote> : <>
        <div className="flex flex-wrap items-center gap-2">
          <strong>{run.title}</strong><span>{RUN_STATUS_LABEL[run.status as RunStatus]}</span>
          <a className="ml-auto underline" href={`?module=runs&run=${run.id}&project=${run.project_id}`}>查看执行单 ↗</a>
        </div>
        {!closed && <>
          <h2>当前推荐</h2>
          {current.length ? <ul className="engine-guide-list">{current.map(item=>
            <li key={item.ref}><strong>{item.title}</strong><span>{item.reason}</span>{item.summary && <small>{item.summary}</small>}</li>)}</ul>
            : <EmptyNote>当前步骤没有匹配的资料。</EmptyNote>}
        </>}
        <div className="flex flex-wrap items-center gap-2">
          <h2>推送记录 · {history.length}</h2>
          {history.length>0 && <select aria-label="反馈状态" className="ml-auto" value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="">全部状态</option>{Object.entries(feedback).map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select>}
        </div>
        {visible.length ? <ul className="engine-guide-list">{visible.map((item,i)=>
          <li key={item.ref+i}><small>{item.step_title ?? "执行单"} · {feedback[item.state]}</small>
            <strong>{item.title}</strong>{item.reason && <span>{item.reason}</span>}
            {item.summary && <small>{item.summary}</small>}{item.ref!==item.title && <small>{item.ref}</small>}</li>)}</ul> :
          <EmptyNote>{history.length?"没有符合该状态的记录。":"这张执行单暂无推送记录。"}</EmptyNote>}
      </>}
    </>}
  </div>;
}
