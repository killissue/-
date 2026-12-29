import { lazy, Suspense, useId, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  isProjectCache, findDesignResources, getResourceLayer, isLocalSoundFile, isLocalModelFile, designResourcePrompt, designResourceIds, designResourceToken, resourceKinds, resourceLayers,
  type MotionResource, type ResourceKind, type ResourceLayer,
} from "../../shared/design-resources.mjs";
import { api } from "./api";
import CollectionLibrary from "./CollectionLibrary";
import { DesignResourceEditor, useRefreshDesignCatalog } from "./DesignResourceEditor";
import { SoundSampleLibrary } from "./SoundSampleLibrary";
import { useDesignResourceCatalog, useResourceSync } from "./design-resource-catalog";
import { MissingPackCard, ResourcePackPanel } from "./ResourcePackPanel";
import { favoriteFirst } from "../../shared/library-ranking.mjs";
import { FavoriteButton, useLibraryFavorites } from "./library-favorites";
import { designPurpose, ResourcePurpose } from "./ResourcePurpose";
import "./design-resource-library.css";

const ModelPreview = lazy(()=>import("./ModelResourcePreview"));
const pageSize = 12;
const durationFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });

function CopyResourcePrompt({ entries, batch = false }: { entries: MotionResource[]; batch?: boolean }) {
  const [result, setResult] = useState<{ text: string; copied: boolean }>();
  const prompt = designResourcePrompt(entries);
  const current = result?.text === prompt ? result : undefined;
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setResult({ text: prompt, copied: true });
    } catch {
      setResult({ text: prompt, copied: false });
    }
  }
  return <>
    <button type="button" className="app-button" disabled={!prompt} onClick={copy}
      title="复制后可直接粘贴给 AI，按资源 ID 定位">{batch ? "复制所选提示词" : "复制 AI 提示词"}</button>
    {current && <span className="motion-resource-meta" role="status">
      {current.copied ? "已复制，可直接粘贴给 AI。" : "剪贴板不可用，请手动复制提示词。"}
    </span>}
    {current && !current.copied && <textarea className="w-full min-w-0" aria-label="设计资源 AI 提示词"
      rows={6} readOnly value={prompt} onFocus={event => event.currentTarget.select()} />}
  </>;
}

function ResourceCard({ entry, syncLabel, missingPack, initiallyOpen, usageCount, favorite, favoritesReady, batch, selected, onSelect, onPromote }: {
  syncLabel: string; missingPack?: { pack_id: string; version: string; bytes: number; state: "available" | "downloading" | "installed" | "broken" }; batch: boolean; selected: boolean; onSelect: () => void; onPromote: () => void; entry: MotionResource; initiallyOpen: boolean; usageCount: number; favorite: boolean; favoritesReady: boolean }) {
  const [editing, setEditing] = useState(false);
  const [showModel,setShowModel]=useState(false);
  const [deleting, setDeleting] = useState(false);
  const refresh = useRefreshDesignCatalog();
  const remove = useMutation({
    mutationFn: (deleteFiles: boolean) => api.deleteDesignResource({
      catalog: "design-assets", id: entry.id, expected: entry as unknown as Record<string, unknown>, delete_files: deleteFiles,
    }),
    onSuccess: () => refresh(),
  });
  const deletedFileCount = remove.data?.removed_files.filter(ref => !ref.endsWith("/")).length ?? 0;
  const skillMap = entry.reverse_skill && entry.files?.find(file => file.ref === "/guides/design-assets/" + entry.id + "/skill-map.html");
  const layer = getResourceLayer(entry.kind);
  const soundFiles = entry.kind === "sound" ? (entry.files ?? []).filter(file => isLocalSoundFile(file.ref)) : [];
  const modelFile=entry.kind==="model"?entry.files?.find(file=>isLocalModelFile(file.ref)):undefined;
  const unavailable=!!missingPack||syncLabel==="未同步"||syncLabel==="资源包未下载";
  const localPreview = entry.preview?.startsWith("/guides/design-assets/") ? entry.preview : undefined;
  return <li className="motion-resource-result" data-picked={selected}>
    {batch && <label className="resource-pick">
      <input type="checkbox" aria-label={"选择 " + entry.title} checked={selected} onChange={onSelect} />选择
    </label>}
    <details className="motion-resource-card" data-resource-layer={layer} open={initiallyOpen || undefined} onToggle={event=>{if(!event.currentTarget.open)setShowModel(false)}}>
      <summary>
        <span className="motion-resource-summary">
          {unavailable ? <span className="motion-resource-meta">{missingPack?"待安装":"待补齐"}</span> : entry.poster && <img className="resource-thumb" loading="lazy" alt="" src={entry.poster} />}
          <span className="resource-purpose-heading">
            <ResourcePurpose kind={entry.reverse_skill ? "skill" : designPurpose(entry)} />
            <span className="motion-resource-title">{entry.title}</span>
          </span>
          <span className="motion-resource-meta motion-resource-attributes">
            <span className="motion-resource-layer-tag">{resourceKinds[entry.kind]}</span>
            {syncLabel && <strong title="检查本地附件、预览和下载文件">{syncLabel}</strong>}
            {isProjectCache(entry) && <span>工程缓存</span>}
            {entry.author ? <span>{entry.author}</span> : null}
            {usageCount > 0 ? <span>审片批注引用 {usageCount} 次</span> : null}
            {entry.duration ? <span>{durationFormat.format(entry.duration)} 秒</span> : null}
          </span>
        </span>
      </summary>
      <div className="motion-resource-content">
        {missingPack ? <MissingPackCard title={entry.title} pack_id={missingPack.pack_id} version={missingPack.version} bytes={missingPack.bytes} state={missingPack.state} />
          : syncLabel ? <p role="status">{syncLabel === "未同步" ? "有本地文件缺失或为空。补齐后刷新页面即可复查。" : syncLabel === "资源包未下载" ? "资源包尚未下载到本机。" : "暂时无法核对本地文件，请稍后刷新。"}</p> : null}
        {!unavailable && soundFiles.length ? <ul className="motion-sound-previews" aria-label="音效试听">{soundFiles.map(file=>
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
        {unavailable ? null : localPreview ? <video src={localPreview} poster={entry.poster} controls playsInline preload="none" width="640" height="360"
          aria-label={entry.title + "无声预览"} />
          : entry.poster ? <img src={entry.poster} alt={entry.title + "预览"} width="640" height="360" loading="lazy" /> : null}
        {!unavailable && modelFile?.model && <div>
          <p className="motion-resource-meta">GLB · {Math.round(modelFile.model.bytes/1024)} KB · {modelFile.model.meshes} 网格 · {modelFile.model.nodes} 节点</p>
          <button type="button" className="app-button" aria-expanded={showModel} onClick={()=>setShowModel(value=>!value)}>{showModel?"关闭三维预览":"旋转查看模型"}</button>
          {showModel&&<Suspense fallback={<p role="status">载入三维预览…</p>}><ModelPreview key={modelFile.ref} refPath={modelFile.ref} sha256={modelFile.model.sha256} /></Suspense>}
        </div>}
        <p>{entry.summary}</p>
        {(entry.keep || entry.replace || entry.note) ? <dl>
          {entry.keep ? <div><dt>保留</dt><dd>{entry.keep}</dd></div> : null}
          {entry.replace ? <div><dt>替换</dt><dd>{entry.replace}</dd></div> : null}
          {entry.note ? <div><dt>使用范围</dt><dd>{entry.note}</dd></div> : null}
        </dl> : null}
        {skillMap && <details className="resource-skill-map" open={initiallyOpen}>
          <summary>Skill 思维导图</summary>
          <iframe title="Skill 思维导图" sandbox="" loading="lazy" src={skillMap.ref} />
        </details>}
        <div className="motion-resource-links motion-resource-card-actions" role="group" aria-label="资料操作">
          {entry.archive ? <a href={entry.archive} download className="app-button">{entry.reverse_skill ? "下载 Skill ZIP" : "下载本地源码"}</a> : null}
          {entry.files?.filter(file=>!soundFiles.includes(file)).map(file => <a key={file.ref} href={file.ref} download className="app-button">{file.label}</a>)}
          {entry.preview && !localPreview ? <a href={entry.preview} target="_blank" rel="noreferrer" className="app-button">观看预览 ↗</a> : null}
          {entry.guide ? <a href={entry.guide} target="_blank" rel="noreferrer" className="app-button">{entry.reverse_skill ? "阅读手法表" : "阅读制作资料"}</a> : null}
          {entry.original ? <a href={entry.original} target="_blank" rel="noreferrer" className="app-button">查看原作</a> : null}
          <CopyResourcePrompt entries={[entry]} />
          {!batch && <div className="motion-resource-management" role="group" aria-label="管理资料">
            {isProjectCache(entry) && <button type="button" className="app-button is-primary" onClick={onPromote}>转为长期资料</button>}
            <button type="button" className="app-button" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? "收起编辑" : "编辑"}</button>
            {deleting || remove.isSuccess ? null : <button type="button" className="app-button is-danger" onClick={() => { remove.reset(); setDeleting(true); }}>删除</button>}
          </div>}
        </div>
        {remove.isSuccess ? <p className="motion-resource-meta" role="status">已删除{deletedFileCount ? "，同时删除了 " + deletedFileCount + " 个本地文件" : ""}，列表正在刷新。</p>
          : deleting ? <div className="motion-resource-links" role="group" aria-label="确认删除">
          <p className="motion-resource-meta">删除资料「{entry.title}」？共享文件、影棚已引用的模型原件和未登记文件会保留。</p>
          {remove.isPending ? <span className="motion-resource-meta" role="status">正在删除…</span> : null}
          <button type="button" className="app-button is-danger" disabled={remove.isPending} onClick={() => remove.mutate(true)}>删除资料和本地文件</button>
          <button type="button" className="app-button is-danger" disabled={remove.isPending} onClick={() => remove.mutate(false)}>只从目录移除，保留文件</button>
          <button type="button" className="app-button is-quiet" disabled={remove.isPending} onClick={() => setDeleting(false)}>取消</button>
        </div> : null}
        {remove.error ? <p role="alert">{remove.error.message}</p> : null}
        {editing ? <DesignResourceEditor entry={entry} onClose={() => setEditing(false)} /> : null}
      </div>
    </details>
    <FavoriteButton item={{ kind: "resource", id: entry.id }} title={entry.title} active={favorite} disabled={!favoritesReady} />
  </li>;
}

type LibraryCategory = "cache" | "long" | "reverse" | "model";

export default function DesignResourceLibrary() {
  const heading = useId();
  const queryId = useId();
  const typeId = useId();
  const [requested] = useState(() => new URLSearchParams(window.location.search).get("asset") ?? "");
  const [exact] = useState(() => new URLSearchParams(window.location.search).get("exact") === "1");
  const [mine,setMine]=useState(()=>new URLSearchParams(window.location.search).get("collection")==="mine");
  const [samples,setSamples]=useState(()=>new URLSearchParams(window.location.search).get("collection")==="sound");
  const directory=!mine&&!samples;
  const [query, setQuery] = useState(requested);
  const [kind, setKind] = useState<ResourceKind | "">("");
  const [page, setPage] = useState(0);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [layout,setLayout] = useState<"tiles"|"list">("tiles");
  const [tileSize, setTileSize] = useState(20);
  const [adding, setAdding] = useState(false);
  const [sortBy, setSortBy] = useState<"default" | "usage">("default");
  const catalog = useDesignResourceCatalog(true);
  const allEntries = catalog.data?.resources ?? [];
  const [category, setCategory] = useState<LibraryCategory | undefined>(() => {
    const value = new URLSearchParams(window.location.search).get("storage");
    return value === "cache" || value === "reverse" || value === "long" || value === "model" ? value : undefined;
  });
  const target = allEntries.find(item => item.id === requested);
  const active = category ?? (target?.kind==="model" ? "model" : target?.reverse_skill ? "reverse" : target && isProjectCache(target) ? "cache" : "long");
  const cache = active === "cache";
  const cachedCount = allEntries.filter(isProjectCache).length;
  // A shortcut to existing resources, independent of cache/promote status.
  const reverseSkills = allEntries.filter(item => item.reverse_skill);
  const models=allEntries.filter(item=>item.kind==="model");
  const pastedIds = new Set(designResourceIds(query));
  const entries = pastedIds.size ? allEntries.filter(item => pastedIds.has(item.id))
    : active === "reverse" ? reverseSkills : active==="model"?models:allEntries.filter(item => isProjectCache(item) === cache);
  const [batch, setBatch] = useState(false);
  const [picked, setPicked] = useState<MotionResource[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [feedback, setFeedback] = useState("");
  const refresh = useRefreshDesignCatalog();
  const manage = useMutation({
    mutationFn: ({ items, kind, files = false }: { items: MotionResource[]; kind: "delete" | "promote"; files?: boolean }) =>
      api.manageDesignResources({
        items: items.map(item => ({ id: item.id, expected: item as unknown as Record<string, unknown> })),
        operation: kind === "delete" ? { kind, delete_files: files } : { kind },
      }),
    onSuccess: async (data, { kind, files }) => {
      setFeedback(kind === "promote" ? "已将 " + data.count + " 条工程缓存转为长期资料。"
        : "已移除 " + data.count + " 条资料" + (files ? "，删除 " + data.removed_files.filter(path => !path.endsWith("/")).length + " 个文件。" : "，本地文件已保留。"));
      setBatch(false); setConfirm(false); setPicked([]);
      await refresh();
    },
    onError: async () => { setConfirm(false); setPicked([]); await refresh(); },
  });
  function resetSelection() {
    setPicked([]); setConfirm(false); setFeedback(""); manage.reset();
  }
  function switchCategory(next: LibraryCategory) {
    resetSelection(); setBatch(false); setCategory(next); setMine(false); setSamples(false); setPage(0); setAdding(false);
    setQuery(""); setKind(""); setOnlyFavorites(false);
  }
  const favorites = useLibraryFavorites(!mine);
  const usage = useQuery({ queryKey: ["design-resource-usage"], staleTime: Infinity, enabled: !mine, queryFn: () => api.getDesignResourceUsage({}) });
  const usageCounts = usage.data?.counts ?? {};
  const filtered = exact && query === requested
    ? entries.filter(entry => entry.id === requested && (!kind || entry.kind === kind))
    : findDesignResources(entries, query, kind);
  // 按真实的审片批注引用次数排序，不是编造的热度；没被引用过的资源保持目录原有顺序靠后。
  const isFavorite = (entry: MotionResource) => favorites.resources.has(entry.id);
  const results = favoriteFirst(onlyFavorites ? filtered.filter(isFavorite) : filtered, isFavorite,
    sortBy === "usage" ? (a, b) => (usageCounts[b.id] ?? 0) - (usageCounts[a.id] ?? 0) : undefined);
  const count = (type: ResourceKind) => entries.filter(entry => entry.kind === type).length;
  const pages = Math.ceil(results.length / pageSize);
  const shownPage = Math.min(page, Math.max(0, pages - 1));
  const sortId = useId();
  const visible = results.slice(shownPage * pageSize, (shownPage + 1) * pageSize);
  const syncLabel = useResourceSync(directory ? visible.map(item => item.id) : []);
  const pickedIds = new Set(picked.map(item => item.id));
  const notPicked = visible.filter(item => !pickedIds.has(item.id));
  const pageIds = new Set(visible.map(item => item.id));

  return <section className="motion-resource-library" aria-labelledby={heading}>
    <h2 className="sr-only" id={heading}>设计资料库</h2>
    <div className="motion-resource-toolbar resource-directory-categories">
      <div className="desk-switch" role="group" aria-label="资料分类">
        <button type="button" aria-pressed={directory && active === "long"} onClick={() => switchCategory("long")}>长期资料（{allEntries.length - cachedCount}）</button>
        <button type="button" aria-pressed={directory && cache} onClick={() => switchCategory("cache")}>工程文件资料（{cachedCount}）</button>
        <button type="button" aria-pressed={directory && active === "reverse"} onClick={() => switchCategory("reverse")}>逆向 Skill（{reverseSkills.length}）</button>
        <button type="button" aria-pressed={!mine && samples} onClick={() => {
          resetSelection(); setBatch(false); setAdding(false); setMine(false); setSamples(true);
        }}>声音采样库</button>
        <button type="button" aria-pressed={directory && active==="model"} onClick={()=>switchCategory("model")}>三维模型库</button>
        <button type="button" aria-pressed={mine} onClick={() => {
          resetSelection(); setBatch(false); setAdding(false); setMine(current => !current);
        }}>收藏{mine && <span className="resource-favorites-check" aria-hidden="true">✓</span>}</button>
      </div>
      {directory && <ul className="motion-resource-layer-legend" title="色边表示资源用途，与评级和验证状态无关" aria-label="适用范围，由通用到具体">
        {(Object.keys(resourceLayers) as ResourceLayer[]).map(level => (
          <li key={level} data-resource-layer={level}><span className="motion-resource-layer-tag">{resourceLayers[level]}</span></li>
        ))}
      </ul>}
    </div>
    {directory && <ResourcePackPanel compact />}
    {directory && <div className="motion-resource-toolbar resource-directory-actions">
      {active !== "reverse" && <button type="button" className="app-button is-primary" aria-expanded={adding}
        disabled={batch} onClick={() => setAdding(value => !value)}>{adding ? "收起新增" : "新增本地资料"}</button>}
      <button type="button" className="app-button" disabled={manage.isPending} aria-pressed={batch}
        onClick={() => { resetSelection(); setAdding(false); setBatch(!batch); }}>{batch ? "退出批量管理" : "批量管理"}</button>
    </div>}
    {mine ? <CollectionLibrary /> : samples ? <SoundSampleLibrary catalog={catalog} /> : <>
    {pastedIds.size > 0 && catalog.isSuccess ? <p className="motion-resource-meta" role="status">
      按引用跨分类查找，找到 {entries.length} / {pastedIds.size} 条。
      {entries.length < pastedIds.size && "部分资源已移除或不在本机目录。"}
    </p> : cache && <p className="motion-resource-meta">工程中保存的可复用资源归为缓存。缓存和长期资料都可引用，转正不移动文件。</p>}
    {adding ? <DesignResourceEditor entry={null} initialCache={cache} initialKind={active==="model"?"model":kind||undefined} onClose={() => setAdding(false)} /> : null}
    <search className="motion-resource-filter" aria-label="搜索设计资料">
      <div className="motion-resource-field">
        <label htmlFor={queryId}>关键词</label>
        <input id={queryId} type="search" value={query} maxLength={150} autoComplete="off" spellCheck={false}
          onPaste={event => {
            const ids = designResourceIds(event.clipboardData.getData("text/plain"));
            if (!ids.length) return;
            event.preventDefault();
            const matches = allEntries.filter(item => ids.includes(item.id));
            switchCategory(matches.length && matches.every(item=>item.kind==="model")?"model":matches.length && matches.every(item => item.reverse_skill) ? "reverse"
              : matches.length && matches.every(isProjectCache) ? "cache" : "long");
            setQuery(ids.map(designResourceToken).join(" "));
          }}
          placeholder={active === "reverse" ? "风格名称、画面手法或粘贴引用…" : "关键词、资源 ID 或粘贴提示词…"} onChange={event => { resetSelection(); setQuery(event.target.value); setPage(0); }} />
      </div>
      {active!=="model"&&<div className="motion-resource-field">
        <label htmlFor={typeId}>资源类型</label>
        <select id={typeId} value={kind} onChange={event => { resetSelection(); setKind(event.target.value as ResourceKind | ""); setPage(0); }}>
          <option value="">全部资源（{entries.length}）</option>
          {(Object.keys(resourceKinds) as ResourceKind[]).map(type => (
            <option key={type} value={type}>{resourceKinds[type]}（{count(type)}）</option>
          ))}
        </select>
      </div>}
      <div className="motion-resource-field">
        <label htmlFor={sortId}>排序</label>
        <select id={sortId} value={sortBy} onChange={event => { setSortBy(event.target.value as "default" | "usage"); setPage(0); }}>
          <option value="default">目录顺序</option>
          <option value="usage">按审片批注引用次数</option>
        </select>
      </div>
    </search>
    {favorites.isError ? <p role="alert">收藏读取失败。<button type="button" className="app-button" onClick={() => void favorites.refetch()}>重试</button></p> : null}
    {sortBy === "usage" && usage.isPending ? <p role="status" className="motion-resource-meta">正在统计引用次数…</p> : null}
    {sortBy === "usage" && usage.isError ? <p role="alert" className="motion-resource-meta">{usage.error.message}</p> : null}
    <div className="motion-resource-toolbar motion-resource-result-tools">
      <div className="desk-switch" role="group" aria-label="资源排列">
        {([["tiles","网格"],["list","列表"]] as const).map(([value,label]) =>
          <button key={value} type="button" aria-pressed={layout === value} onClick={() => setLayout(value)}>{label}</button>)}
      </div>
      {layout === "tiles" && <label className="motion-resource-meta">大小 <input aria-label="网格大小" type="range" min={14} max={28}
        value={tileSize} onChange={event => setTileSize(Number(event.target.value))} /></label>}
      <button type="button" className="app-button" aria-pressed={onlyFavorites}
        onClick={() => { resetSelection(); setOnlyFavorites(value => !value); setPage(0); }}>已收藏资料</button>
      {catalog.isPending || (onlyFavorites && favorites.isPending) ? <p role="status">正在读取列表…</p> : catalog.isError ? (
        <p role="alert">{catalog.error.message} <button type="button" className="app-button" onClick={() => void catalog.refetch()}>重试</button></p>
      ) : <p role="status" className="motion-resource-meta">
        {results.length ? results.length + " 条资源" + (pages > 1 ? " · 第 " + (shownPage + 1) + " / " + pages + " 页" : "") : active === "reverse" && !entries.length ? "暂无逆向 Skill。在逆向工程中点击「导出 Skill」，选择「安装到设计资料库」即可在这里查看。" : onlyFavorites ? "没有符合条件的已收藏资料。点资料卡的星标即可收藏。" : "没有匹配的资源。"}
      </p>}

    </div>
    {batch && <fieldset className="resource-batch" aria-label="批量管理资料" disabled={manage.isPending}>
      <div className="resource-batch-count" role="status">已选 {picked.length} 条，最多 100 条</div>
      {confirm ? <div role="group" aria-label="确认批量删除">
        <p>确定移除这 {picked.length} 条资料吗？删除本地文件可能影响已有工程。共享文件、影棚已引用的模型原件和未登记文件会保留。</p>
        <ul>{picked.map(item => <li key={item.id}>{item.title}</li>)}</ul>
        <div className="motion-resource-links">
          <button type="button" className="app-button" onClick={() => setConfirm(false)}>取消</button>
          <button type="button" className="app-button" onClick={() => manage.mutate({ items: picked, kind: "delete" })}>只从目录移除，保留文件</button>
          <button type="button" className="app-button is-danger" onClick={() => manage.mutate({ items: picked, kind: "delete", files: true })}>删除资料和本地文件</button>
        </div>
      </div> : <div className="motion-resource-links">
        <button type="button" className="app-button" disabled={!visible.length || picked.length + notPicked.length > 100}
          onClick={() => setPicked(notPicked.length ? [...picked, ...notPicked] : picked.filter(item => !pageIds.has(item.id)))}>
          {visible.length && !notPicked.length ? "取消本页" : "全选本页"}</button>
        <button type="button" className="app-button" disabled={!picked.length} onClick={resetSelection}>清空选择</button>
        <CopyResourcePrompt entries={picked} batch />
        {cache && <button type="button" className="app-button" disabled={!picked.length} onClick={() => manage.mutate({ items: picked, kind: "promote" })}>批量转正</button>}
        <button type="button" className="app-button is-danger" disabled={!picked.length} onClick={() => setConfirm(true)}>批量删除</button>
      </div>}
    </fieldset>}
    {manage.error && <p role="alert">{manage.error.message}</p>}
    {feedback && <p role="status">{feedback}</p>}
    <div className="resource-page-body">
      {!catalog.isError && pages > 1 ? <nav className="resource-edge-nav" aria-label="资源分页">
        <button type="button" className="app-button" disabled={shownPage === 0} onClick={() => setPage(shownPage - 1)} aria-label="上一页" title="上一页"><span aria-hidden="true">◀</span></button>
        <button type="button" className="app-button" disabled={shownPage + 1 >= pages} onClick={() => setPage(shownPage + 1)} aria-label="下一页" title="下一页"><span aria-hidden="true">▶</span></button>
      </nav> : null}
    <ul className="motion-resource-results" data-layout={layout}
      style={layout === "tiles" ? { gridTemplateColumns: `repeat(auto-fill,minmax(min(100%,${tileSize}rem),1fr))` } : undefined}>
      {catalog.data && visible.map(entry => <ResourceCard key={entry.id + String(batch)} syncLabel={syncLabel(entry.id)} missingPack={syncLabel.missingPack(entry.id)}
        batch={batch} selected={pickedIds.has(entry.id)} onSelect={() => {
          if (manage.isPending || confirm) return;
          if (pickedIds.has(entry.id)) setPicked(picked.filter(item => item.id !== entry.id));
          else if (picked.length < 100) setPicked([...picked, entry]);
        }}
        onPromote={() => { if (!manage.isPending) manage.mutate({ items: [entry], kind: "promote" }); }} entry={entry} initiallyOpen={entry.id === requested} usageCount={usageCounts[entry.id] ?? 0} favorite={isFavorite(entry)} favoritesReady={favorites.isSuccess} />)}
    </ul>
    </div>
    </>}
  </section>;
}
