import { useId, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  findOpenMotionResources, getResourceLayer, isLocalSoundFile, openMotionBrief, resourceKinds, resourceLayers,
  type MotionResource, type ResourceKind, type ResourceLayer,
} from "../../shared/openmotion-resources.mjs";
import { api } from "./api";
import CollectionLibrary from "./CollectionLibrary";
import { catalogOf, DesignResourceEditor, useRefreshDesignCatalog } from "./DesignResourceEditor";
import { useDesignResourceCatalog } from "./design-resource-catalog";
import { favoriteFirst } from "../../shared/library-ranking.mjs";
import { FavoriteButton, useLibraryFavorites } from "./library-favorites";
import "./openmotion-library.css";

const pageSize = 12;
const durationFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });

function ResourceCard({ entry, commit, initiallyOpen, usageCount, favorite, favoritesReady }: { entry: MotionResource; commit: string; initiallyOpen: boolean; usageCount: number; favorite: boolean; favoritesReady: boolean }) {
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const refresh = useRefreshDesignCatalog();
  const remove = useMutation({
    mutationFn: (deleteFiles: boolean) => api.deleteDesignResource({
      catalog: catalogOf(entry), id: entry.id, expected: entry as unknown as Record<string, unknown>, delete_files: deleteFiles,
    }),
    onSuccess: () => refresh(),
  });
  const deletedFileCount = remove.data?.removed_files.filter(ref => !ref.endsWith("/")).length ?? 0;
  const upstream = catalogOf(entry) === "openmotion";
  const hasFiles = !upstream || Boolean(entry.poster || entry.archive || entry.preview || entry.files?.length);
  const creating = useRef(false);
  const brief = openMotionBrief(entry, commit);
  const localDesign = entry.origin === "local-design";
  const layer = getResourceLayer(entry.kind);
  const soundFiles=entry.kind==="sound" && localDesign ? (entry.files??[]).filter(file=>isLocalSoundFile(file.ref)) : [];
  const localPreview = entry.preview?.startsWith("/guides/openmotion/previews/") ? entry.preview : undefined;
  const draft = useMutation({
    mutationFn: () => api.createProject({ name: entry.title + " · 改编草稿", goal: "参考 OpenMotion 资源「" + entry.title + "」进行改编", script: brief }),
    onSettled: () => { creating.current = false; },
  });
  async function copyBrief() {
    try {
      await navigator.clipboard.writeText(brief);
      setNotice("已复制创作引用。");
    } catch {
      setNotice("剪贴板不可用，可从下方创作引用中手动复制。");
    }
  }
  return <li className="motion-resource-result">
    <details className="motion-resource-card" data-resource-layer={layer} open={initiallyOpen || undefined}>
      <summary>
        <span className="motion-resource-summary">
          <span className="motion-resource-title">{entry.title}</span>
          <span className="motion-resource-meta motion-resource-attributes">
            <span className="motion-resource-layer-tag">{resourceKinds[entry.kind]}</span>
            {entry.author ? <span>{entry.author}</span> : null}
            {usageCount > 0 ? <span>审片引用 {usageCount} 次</span> : null}
            {entry.duration ? <span>{durationFormat.format(entry.duration)} 秒</span> : null}
          </span>
        </span>
      </summary>
      <div className="motion-resource-content">
        {soundFiles.length ? <ul className="motion-sound-previews" aria-label="音效试听">{soundFiles.map(file=>
          <li key={file.ref}>
            <span>{file.label}</span>
            <audio src={file.ref} controls preload="none" aria-label={`试听 ${file.label}`}
              onPlay={event=>{
                const player=event.currentTarget;
                player.closest(".motion-resource-library")?.querySelectorAll<HTMLAudioElement>(".motion-sound-previews audio")
                  .forEach(other=>{if(other!==player) other.pause()});
              }}/>
            <a href={file.ref} download className="app-button" aria-label={`下载 ${file.label}`}>下载</a>
          </li>)}</ul> : null}
        {localPreview ? <video src={localPreview} poster={entry.poster} controls playsInline preload="none" width="640" height="360"
          aria-label={entry.title + "无声预览"} />
          : entry.poster ? <img src={entry.poster} alt={localDesign ? entry.title + "姿态预览" : ""} width="640" height="360" loading="lazy" /> : null}
        <p>{entry.summary}</p>
        {(entry.keep || entry.replace || entry.note) ? <dl>
          {entry.keep ? <div><dt>保留</dt><dd>{entry.keep}</dd></div> : null}
          {entry.replace ? <div><dt>替换</dt><dd>{entry.replace}</dd></div> : null}
          {entry.note ? <div><dt>使用范围</dt><dd>{entry.note}</dd></div> : null}
        </dl> : null}
        <div className="motion-resource-links motion-resource-card-actions" role="group" aria-label="资料操作">
          {entry.archive ? <a href={entry.archive} download className="app-button">下载本地源码</a> : null}
          {entry.files?.filter(file=>!soundFiles.includes(file)).map(file => <a key={file.ref} href={file.ref} download className="app-button">{file.label}</a>)}
          {entry.preview && !localPreview ? <a href={entry.preview} target="_blank" rel="noreferrer" className="app-button">观看预览 ↗</a> : null}
          {entry.guide ? <a href={entry.guide} target="_blank" rel="noreferrer" className="app-button">阅读制作资料</a> : null}
          {!localDesign ? <a href={entry.source} target="_blank" rel="noreferrer" className="app-button">上游文件</a> : null}
          {entry.original ? <a href={entry.original} target="_blank" rel="noreferrer" className="app-button">查看原作</a> : null}
          <button type="button" className="app-button" onClick={copyBrief}>复制创作引用</button>
          {!localDesign && (draft.data ? <a className="app-button" href={"/?module=projects&project=" + draft.data.id} target="_blank" rel="noreferrer">打开创作草稿</a>
            : <button type="button" className="app-button motion-resource-create" disabled={draft.isPending} onClick={() => {
              if (creating.current) return;
              creating.current = true;
              setNotice("");
              draft.mutate();
            }}>{draft.isPending ? "正在建立草稿…" : "建立改编草稿"}</button>)}
          <div className="motion-resource-management" role="group" aria-label="管理资料">
            <button type="button" className="app-button" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? "收起编辑" : "编辑"}</button>
            {deleting || remove.isSuccess ? null : <button type="button" className="app-button" onClick={() => { remove.reset(); setDeleting(true); }}>删除</button>}
          </div>
        </div>
        {remove.isSuccess ? <p className="motion-resource-meta" role="status">已删除{deletedFileCount ? "，同时删除了 " + deletedFileCount + " 个本地文件" : ""}，列表正在刷新。</p>
          : deleting ? <div className="motion-resource-links" role="group" aria-label="确认删除">
          <p className="motion-resource-meta">删除资料「{entry.title}」？{upstream ? "这会直接修改上游 OpenMotion 目录。" : ""}{hasFiles ? "共享文件和未登记文件会保留。" : ""}</p>
          {remove.isPending ? <span className="motion-resource-meta" role="status">正在删除…</span> : null}
          {hasFiles ? <button type="button" className="app-button" disabled={remove.isPending} onClick={() => remove.mutate(true)}>删除资料和本地文件</button> : null}
          <button type="button" className="app-button" disabled={remove.isPending} onClick={() => remove.mutate(false)}>{hasFiles ? "只从目录移除，保留文件" : "确认删除"}</button>
          <button type="button" className="app-button" disabled={remove.isPending} onClick={() => setDeleting(false)}>取消</button>
        </div> : null}
        {remove.error ? <p role="alert">{remove.error.message}</p> : null}
        {editing ? <DesignResourceEditor entry={entry} onClose={() => setEditing(false)} /> : null}
        {draft.error ? <p role="alert">{draft.error.message}</p> : null}
        <p className="motion-resource-meta" role="status">{notice || (draft.data ? "已在导演台建立创作草稿。" : "")}</p>
        {notice.startsWith("剪贴板") ? <textarea aria-label="创作引用" rows={6} readOnly value={brief} /> : null}
      </div>
    </details>
    <FavoriteButton item={{ kind: "resource", id: entry.id }} title={entry.title} active={favorite} disabled={!favoritesReady} />
  </li>;
}

export default function OpenMotionLibrary() {
  const heading = useId();
  const queryId = useId();
  const typeId = useId();
  const [requested] = useState(() => new URLSearchParams(window.location.search).get("asset") ?? "");
  const [exact] = useState(() => new URLSearchParams(window.location.search).get("exact") === "1");
  const [mine,setMine]=useState(()=>new URLSearchParams(window.location.search).get("collection")==="mine");
  const [query, setQuery] = useState(requested);
  const [kind, setKind] = useState<ResourceKind | "">("");
  const [page, setPage] = useState(0);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sortBy, setSortBy] = useState<"default" | "usage">("default");
  const catalog = useDesignResourceCatalog(!mine);
  const entries = catalog.data?.resources ?? [];
  const favorites = useLibraryFavorites(!mine);
  const usage = useQuery({ queryKey: ["design-resource-usage"], staleTime: Infinity, enabled: !mine, queryFn: () => api.getDesignResourceUsage({}) });
  const usageCounts = usage.data?.counts ?? {};
  const filtered = exact && query === requested
    ? entries.filter(entry => entry.id === requested && (!kind || entry.kind === kind))
    : findOpenMotionResources(entries, query, kind);
  // 按真实的审片批注引用次数排序，不是编造的热度；没被引用过的资源保持目录原有顺序靠后。
  const isFavorite = (entry: MotionResource) => favorites.resources.has(entry.id);
  const results = favoriteFirst(onlyFavorites ? filtered.filter(isFavorite) : filtered, isFavorite,
    sortBy === "usage" ? (a, b) => (usageCounts[b.id] ?? 0) - (usageCounts[a.id] ?? 0) : undefined);
  const count = (type: ResourceKind) => entries.filter(entry => entry.kind === type).length;
  const pages = Math.ceil(results.length / pageSize);
  const shownPage = Math.min(page, Math.max(0, pages - 1));
  const source = catalog.data && "https://github.com/nexu-io/openmotion/tree/" + catalog.data.commit + "/library";
  const sortId = useId();

  return <section className="motion-resource-library" aria-labelledby={heading}>
    <header className="motion-resource-heading">
      <div>
        <h2 id={heading}>设计资料库</h2>
        <p>查找基础人物、音效包、动效参考和可复用源码。</p>
      </div>
      {source && !mine ? <a href={source} target="_blank" rel="noreferrer">查看上游资源库 ↗</a> : null}
    </header>
    <div className="motion-resource-toolbar">
      <div className="motion-resource-links" role="group" aria-label="资料库视图">
        <button type="button" className="app-button" aria-pressed={!mine} onClick={() => setMine(false)}>资源目录</button>
        <button type="button" className="app-button" aria-pressed={mine} onClick={() => setMine(true)}>我的收藏</button>
      </div>
      {!mine ? <button type="button" className="app-button is-primary" aria-expanded={adding}
        onClick={() => setAdding(value => !value)}>{adding ? "收起新增" : "新增本地资料"}</button> : null}
    </div>
    {mine ? <CollectionLibrary /> : <>
    {adding ? <DesignResourceEditor entry={null} initialKind={kind||undefined} onClose={() => setAdding(false)} /> : null}
    <div className="motion-resource-guide">
      <ul className="motion-resource-layer-legend" aria-label="适用范围，由通用到具体">
        {(Object.keys(resourceLayers) as ResourceLayer[]).map(level => (
          <li key={level} data-resource-layer={level}><span className="motion-resource-layer-tag">{resourceLayers[level]}</span></li>
        ))}
      </ul>
      <p className="motion-resource-meta">色边只区分资源用途，不代表评级或验证状态。</p>
    </div>
    <search className="motion-resource-filter" aria-label="搜索设计资料">
      <div className="motion-resource-field">
        <label htmlFor={queryId}>关键词</label>
        <input id={queryId} type="search" value={query} maxLength={150} autoComplete="off" spellCheck={false}
          placeholder="基础人物、音效、缓动、字幕…" onChange={event => { setQuery(event.target.value); setPage(0); }} />
      </div>
      <div className="motion-resource-field">
        <label htmlFor={typeId}>资源类型</label>
        <select id={typeId} value={kind} onChange={event => { setKind(event.target.value as ResourceKind | ""); setPage(0); }}>
          <option value="">全部资源（{entries.length}）</option>
          {(Object.keys(resourceKinds) as ResourceKind[]).map(type => (
            <option key={type} value={type}>{resourceKinds[type]}（{count(type)}）</option>
          ))}
        </select>
      </div>
      <div className="motion-resource-field">
        <label htmlFor={sortId}>排序</label>
        <select id={sortId} value={sortBy} onChange={event => { setSortBy(event.target.value as "default" | "usage"); setPage(0); }}>
          <option value="default">目录顺序</option>
          <option value="usage">按审片引用次数</option>
        </select>
      </div>
    </search>
    {favorites.isError ? <p role="alert">收藏读取失败。<button type="button" className="app-button" onClick={() => void favorites.refetch()}>重试</button></p> : null}
    {sortBy === "usage" && usage.isPending ? <p role="status" className="motion-resource-meta">正在统计引用次数…</p> : null}
    {sortBy === "usage" && usage.isError ? <p role="alert" className="motion-resource-meta">{usage.error.message}</p> : null}
    <div className="motion-resource-toolbar motion-resource-result-tools">
      <button type="button" className="app-button" aria-pressed={onlyFavorites}
        onClick={() => { setOnlyFavorites(value => !value); setPage(0); }}>已收藏资料</button>
      {catalog.isPending || (onlyFavorites && favorites.isPending) ? <p role="status">正在读取列表…</p> : catalog.isError ? (
        <p role="alert">{catalog.error.message} <button type="button" className="app-button" onClick={() => void catalog.refetch()}>重试</button></p>
      ) : <p role="status" className="motion-resource-meta">
        {results.length ? results.length + " 条资源" + (pages > 1 ? " · 第 " + (shownPage + 1) + " / " + pages + " 页" : "") : onlyFavorites ? "没有符合条件的已收藏资料。点资料卡的星标即可收藏。" : "没有匹配的资源。"}
      </p>}
      {!catalog.isError && pages > 1 ? <nav className="motion-resource-links" aria-label="资源分页">
        <button type="button" className="app-button" disabled={shownPage === 0} onClick={() => setPage(shownPage - 1)}>上一页</button>
        <button type="button" className="app-button" disabled={shownPage + 1 >= pages} onClick={() => setPage(shownPage + 1)}>下一页</button>
      </nav> : null}
    </div>
    <ul className="motion-resource-results">
      {catalog.data && results.slice(shownPage * pageSize, (shownPage + 1) * pageSize).map(entry => <ResourceCard key={entry.id} entry={entry} commit={catalog.data.commit} initiallyOpen={entry.id === requested} usageCount={usageCounts[entry.id] ?? 0} favorite={isFavorite(entry)} favoritesReady={favorites.isSuccess} />)}
    </ul>
    </>}
  </section>;
}
