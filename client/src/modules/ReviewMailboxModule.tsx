import { DesignResourceReferences } from "../DesignResourceReferences";
import { DirectorReferenceCard } from "../story-stage/DirectorReferences";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ReviewMailbox } from "../../../shared/review-mailbox";
import "./review-mailbox.css";
import { apiFetch } from "../control-auth";

export function ReviewMailboxModule() {
  const [projectId,setProjectId] = useState("");
  const [source,setSource] = useState<"all"|"video"|"text"|"storyboard">("all");
  const [query,setQuery] = useState("");
  const [selected,setSelected] = useState("");
  const mailbox = useQuery({
    queryKey: ["review-mailbox"],
    queryFn: async ({ signal }) => {
      const response = await apiFetch("/api/review-mailbox", { signal });
      const body = await response.json() as { ok: true; data: ReviewMailbox } | { ok: false; error: string };
      if (!body.ok) throw new Error(body.error);
      if (!response.ok) throw new Error("批注信箱读取失败");
      return body.data;
    },
  });
  const projects = mailbox.data?.projects ?? [];
  const total = projects.reduce((count, project) => count + project.items.length, 0);

  const keyword = query.trim().toLowerCase();
  const groups = projects.filter(p => !projectId || String(p.project_id) === projectId).map(project => ({
    ...project,
    items: project.items.filter(item => (source === "all" || item.source === source) &&
      [project.name,item.text,item.reply?.body,item.source === "video" ? [item.run_title,item.address,item.prompt].join(" ") : item.source==="storyboard" ? item.scene_title : item.quote]
        .join(" ").toLowerCase().includes(keyword)),
  })).filter(p => p.items.length);
  const focused = groups.flatMap(p => p.items).find(item => item.source+":"+item.id === selected);

  return (
    <div className="review-mailbox">
      <header className="page-heading review-mailbox-heading">
        <div>
          <h1>批注信箱</h1>
          {mailbox.data ? <p role="status">{projects.length} 个项目 · {total} 条待处理</p> : null}
        </div>
        <a className="app-button review-mailbox-link" href="/?module=runs">返回审片</a>
      </header>
      {mailbox.isPending ? <p role="status">正在读取批注…</p> : null}
      {mailbox.error ? (
        <p role="alert">读取信箱失败。<button type="button" className="app-button" onClick={() => void mailbox.refetch()}>重试</button></p>
      ) : null}
      {mailbox.data && !projects.length ? <p className="review-mailbox-empty">暂无待处理批注</p> : null}
      {projects.length > 0 && <search className="mailbox-search" aria-label="筛选批注">
        <div className="desk-switch" role="group" aria-label="批注来源">
          {([["all","全部"],["video","审片"],["text","文案"],["storyboard","分镜"]] as const).map(([value,label]) =>
            <button key={value} type="button" aria-pressed={source===value} onClick={() => setSource(value)}>{label}</button>)}
        </div>
        <select aria-label="筛选项目" value={projectId} onChange={event => setProjectId(event.target.value)}>
          <option value="">所有项目</option>
          {projects.map(p => <option key={p.project_id} value={p.project_id}>{p.name}</option>)}
          {projectId && !projects.some(p => String(p.project_id) === projectId) && <option value={projectId}>该项目已无待办</option>}
        </select>
        <input aria-label="搜索批注" type="search" placeholder="搜索批注、原文或回复" value={query} onChange={event => setQuery(event.target.value)} />
      </search>}
      {projects.length > 0 && !groups.length && <p role="status">没有匹配的批注</p>}
      <div className="mailbox-columns">
      <div>
      {groups.map(project => (
        <section className="review-mailbox-project" key={project.project_id}>
          <h2>{project.name}</h2>
          <ul className="review-mailbox-items" role="list">
            {project.items.map(item => {
              const key = item.source+":"+item.id;
              const video = item.source === "video", storyboard = item.source === "storyboard";
              const location = video
                ? [item.run_title, item.media_time === null ? (item.address || (item.frame === null ? "" : "第 " + item.frame + " 帧")) : item.media_time.toFixed(2) + " 秒"].filter(Boolean).join(" · ")
                : storyboard ? item.scene_title : "「" + item.quote + "」" + (item.location.status === "orphaned" ? " · 原选段待定位" : "");
              const linkLabel = video ? "打开审片批注" : storyboard ? "打开分镜批注" : "打开文稿";
              return (
                <li key={key} className="review-mailbox-item" data-source={item.source}>
                  <div className="review-mailbox-copy">
                    <p className="review-mailbox-meta"><strong>{video ? "审片" : storyboard ? "分镜" : "文案"}</strong><span>{location}</span></p>
                    <p className="review-mailbox-body">{item.text || (video ? item.prompt : "") || "选段参考要求"}</p>
                    {item.reply ? <p className="review-mailbox-reply"><strong>{item.reply.author}</strong> {item.reply.body}</p> : null}
                  </div>
                  <button className="app-button" type="button" aria-expanded={focused===item}
                    onClick={event => {
                      const row = event.currentTarget.closest("li");
                      setSelected(focused===item ? "" : key);
                      if (focused !== item) requestAnimationFrame(() => {
                        row?.scrollIntoView({block:"nearest"});
                        row?.querySelector(".mailbox-detail")?.scrollIntoView({block:"nearest"});
                      });
                    }}>{focused===item ? "收起" : "详情"}</button>
                  <a className="app-button review-mailbox-link" href={item.href}
                    aria-label={linkLabel + " · " + project.name + " · 批注 " + item.id}>{linkLabel}</a>
                  {focused===item && <aside className="mailbox-detail" aria-label="批注详情">
                    <p className="desk-caption">{storyboard?"分镜上的导演批注":`第 ${item.version} 版`}{video && item.frame !== null ? " · 第 " + item.frame + " 帧" : ""}</p>
                    {storyboard && item.director_reference && <DirectorReferenceCard reference={item.director_reference}/> }
                    {video && item.prompt && item.text && item.text !== item.prompt && <p>{item.prompt}</p>}
                    <DesignResourceReferences audition resources={video ? item.design_resources
                      : storyboard ? item.sound_resources??[] : item.references?.design_resources??[]}/>
                  </aside>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      </div>
      </div>
    </div>
  );
}
