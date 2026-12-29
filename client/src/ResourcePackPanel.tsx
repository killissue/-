import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import "./design-resource-library.css";
import { TextInput } from "./app/shared";
import { apiFetch } from "./control-auth";

const sizeFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });

export function formatPackBytes(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return sizeFormat.format(bytes / 1024) + " KB";
  return sizeFormat.format(bytes / (1024 * 1024)) + " MB";
}

const stateLabel = {
  available: "可下载",
  downloading: "下载中",
  installed: "已安装",
  broken: "校验失败",
} as const;

const pageSize = 6;
const packKinds: Record<string, string> = { image: "图片", sound: "音频", model: "三维模型", video: "视频" };

function packGroup(pack: { pack_id: string; kind: string }) {
  if (pack.pack_id.startsWith("code-animation-")) return "代码动画";
  if (pack.pack_id.startsWith("vcsl-")) return "VCSL 乐器音效";
  return packKinds[pack.kind] ?? pack.kind;
}

type PackJob = {
  phase: "downloading" | "importing";
  received: number;
  total: number;
  error?: string;
};

function packKey(pack_id: string, version: string) {
  return pack_id + "@" + version;
}

export function useResourcePacks(enabled = true) {
  return useQuery({
    queryKey: ["resource-packs"],
    enabled,
    queryFn: () => api.listResourcePacks({}),
    refetchInterval: query => query.state.data?.packs.some(pack => pack.state === "downloading") ? 400 : false,
  });
}

export function usePackDistribution(enabled = true) {
  return useQuery({
    queryKey: ["pack-distribution"],
    enabled,
    queryFn: () => api.getPackDistribution({}),
  });
}

async function importLocalPack(pack_id: string, version: string, file: File, signal?: AbortSignal) {
  const body = new FormData();
  body.set("pack_id", pack_id);
  body.set("version", version);
  body.set("file", file);
  const response = await apiFetch("/api/pack-import", {
    method: "POST",
    headers: { "X-Director-Client": "local" },
    body,
    signal,
  });
  const payload = await response.json() as { ok: boolean; error?: string };
  if (!response.ok || !payload.ok) throw new Error(payload.error || "资源包导入失败");
}

async function downloadPack(pack_id: string, version: string, signal: AbortSignal) {
  const response = await apiFetch("/actions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Director-Client": "local" },
    body: JSON.stringify({ action: "ensurePack", args: { pack_id, version } }),
    signal,
  });
  const payload = await response.json() as { ok: boolean; error?: string };
  if (!response.ok || !payload.ok) throw new Error(payload.error || "资源包下载失败");
}

export function MissingPackCard({
  title, pack_id, version, bytes, state, onInstalled,
}: {
  title: string; pack_id: string; version: string; bytes: number; state: keyof typeof stateLabel; onInstalled?: () => void;
}) {
  const client = useQueryClient();
  const abortRef = useRef<AbortController | null>(null);
  const [job, setJob] = useState<PackJob | null>(null);
  const download = useMutation({
    mutationFn: async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setJob({ phase: "downloading", received: 0, total: bytes });
      await downloadPack(pack_id, version, controller.signal);
    },
    onSuccess: async () => {
      setJob(null);
      await client.invalidateQueries({ queryKey: ["resource-packs"] });
      await client.invalidateQueries({ queryKey: ["design-resource-catalog"] });
      onInstalled?.();
    },
    onError: error => {
      if ((error as { name?: string }).name === "AbortError") setJob(null);
      else setJob(current => current ? { ...current, error: error instanceof Error ? error.message : "下载失败" } : current);
    },
  });
  const localImport = useMutation({
    mutationFn: (file: File) => importLocalPack(pack_id, version, file),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["resource-packs"] });
      await client.invalidateQueries({ queryKey: ["design-resource-catalog"] });
      onInstalled?.();
    },
  });
  return <div className="missing-pack-card" role="status">
    <p><strong>{title}</strong> 的资源包尚未就绪。</p>
    <p className="motion-resource-meta">{pack_id}@{version} · {formatPackBytes(bytes)} · {stateLabel[state]}</p>
    <button type="button" className="app-button is-primary" disabled={download.isPending || state === "downloading"}
      onClick={() => download.mutate()}>
      {download.isPending || state === "downloading" ? "正在下载…" : "下载资源包（" + formatPackBytes(bytes) + "）"}
    </button>
    {download.isPending ? <button type="button" className="app-button" onClick={() => abortRef.current?.abort()}>取消下载</button> : null}
    {job?.phase === "downloading" ? <progress max={job.total} value={job.received || undefined} /> : null}
    <label className="app-button">导入本地 zip
      <input type="file" accept=".zip,application/zip" hidden disabled={localImport.isPending}
        onChange={event => { const file = event.target.files?.[0]; if (file) localImport.mutate(file); event.target.value = ""; }} />
    </label>
    <p className="motion-resource-meta">离线或下载失败时，请导入与清单 SHA-256 一致的本地 zip。导入仅保存在本机。</p>
    {download.error && (download.error as { name?: string }).name !== "AbortError" ? <p role="alert">{download.error.message}</p> : null}
    {localImport.error ? <p role="alert">{localImport.error.message}</p> : null}
  </div>;
}

export function ResourcePackPanel({ compact = false }: { compact?: boolean }) {
  const packs = useResourcePacks();
  const distribution = usePackDistribution();
  const client = useQueryClient();
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [mirror, setMirror] = useState("");
  const [jobs, setJobs] = useState<Record<string, PackJob>>({});
  const aborts = useRef(new Map<string, AbortController>());
  const cleanup = useMutation({
    mutationFn: () => api.cleanupResourcePacks({}),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ["resource-packs"] }); },
  });
  const saveMirror = useMutation({
    mutationFn: (base_url: string | null) => api.updatePackDistribution({ base_url }),
    onSuccess: async () => {
      setMirror("");
      await client.invalidateQueries({ queryKey: ["pack-distribution"] });
    },
  });
  useEffect(() => {
    const items = packs.data?.packs ?? [];
    setJobs(current => {
      let changed = false;
      const next = { ...current };
      for (const pack of items) {
        const key = packKey(pack.pack_id, pack.version);
        if (next[key]?.phase === "downloading" && typeof pack.received_bytes === "number") {
          next[key] = { ...next[key]!, received: pack.received_bytes, total: pack.bytes };
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [packs.data]);
  if (packs.isPending) return <p role="status">正在读取资源包…</p>;
  if (packs.isError) return <p role="alert">无法读取资源包目录。{packs.error.message}</p>;
  const items = packs.data?.packs ?? [];
  const groups = new Map<string, typeof items>();
  if (!compact) for (const pack of items) {
    const name = packGroup(pack);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(pack);
  }
  const query = search.trim().toLowerCase();
  const matches = query
    ? items.filter(pack => pack.pack_id.toLowerCase().includes(query) || packGroup(pack).toLowerCase().includes(query))
    : groups.get(category) ?? [];
  const pages = Math.ceil(matches.length / pageSize);
  const current = Math.max(0, Math.min(page, pages - 1));
  const source = distribution.data;
  const hints = new Map((source?.packs ?? []).map(pack => [pack.pack_id + "@" + pack.version, pack]));

  async function startDownload(pack_id: string, version: string, total: number) {
    const key = packKey(pack_id, version);
    aborts.current.get(key)?.abort();
    const controller = new AbortController();
    aborts.current.set(key, controller);
    setJobs(current => ({ ...current, [key]: { phase: "downloading", received: 0, total } }));
    try {
      await downloadPack(pack_id, version, controller.signal);
      setJobs(current => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      await client.invalidateQueries({ queryKey: ["resource-packs"] });
      await client.invalidateQueries({ queryKey: ["design-resource-catalog"] });
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") {
        setJobs(current => {
          const next = { ...current };
          delete next[key];
          return next;
        });
        return;
      }
      setJobs(current => ({ ...current, [key]: { phase: "downloading", received: current[key]?.received ?? 0, total, error: error instanceof Error ? error.message : "下载失败" } }));
    } finally {
      if (aborts.current.get(key) === controller) aborts.current.delete(key);
    }
  }

  async function startImport(pack_id: string, version: string, file: File, total: number) {
    const key = packKey(pack_id, version);
    aborts.current.get(key)?.abort();
    const controller = new AbortController();
    aborts.current.set(key, controller);
    setJobs(current => ({ ...current, [key]: { phase: "importing", received: 0, total } }));
    try {
      await importLocalPack(pack_id, version, file, controller.signal);
      setJobs(current => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      await client.invalidateQueries({ queryKey: ["resource-packs"] });
      await client.invalidateQueries({ queryKey: ["design-resource-catalog"] });
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") {
        setJobs(current => {
          const next = { ...current };
          delete next[key];
          return next;
        });
        return;
      }
      setJobs(current => ({ ...current, [key]: { phase: "importing", received: 0, total, error: error instanceof Error ? error.message : "导入失败" } }));
    } finally {
      if (aborts.current.get(key) === controller) aborts.current.delete(key);
    }
  }

  return <section className="resource-pack-panel" aria-label="资源包缓存">
    {!compact && <h3>可下载资源包</h3>}
    {!compact && <details>
    <summary className="cursor-pointer">下载源设置</summary>
    {source ? <p className="motion-resource-meta">当前下载源：{source.base_url}（{source.source === "default" ? "默认 GitHub Releases" : source.source === "env" ? "环境变量 FORMA_PACK_BASE_URL" : source.source === "settings" ? "本机设置" : "运行时覆盖"}）</p> : null}
    <form className="motion-resource-toolbar" onSubmit={event => { event.preventDefault(); saveMirror.mutate(mirror.trim() || null); }}>
      <label>镜像或自定义源
        <TextInput value={mirror} onChange={event => setMirror(event.target.value)} placeholder={source?.default_base_url ?? "https://github.com/killissue/forma/releases/download/packs-v1/"} />
      </label>
      <button type="submit" className="app-button" disabled={saveMirror.isPending}>{saveMirror.isPending ? "正在保存…" : "保存下载源"}</button>
      <button type="button" className="app-button" disabled={saveMirror.isPending} onClick={() => saveMirror.mutate(null)}>恢复默认源</button>
    </form>
    </details>}
    {compact ? (items.length
      ? <p className="motion-resource-meta">{items.length} 个资源包，{items.filter(pack => pack.state === "installed").length} 个已安装。打开具体资料卡可按需下载，完整列表在设置页。</p>
      : <p>当前没有需要按需下载的资源包。</p>
    ) : items.length ? <>
      <div className="pack-categories">
        {Array.from(groups, ([name, entries]) => {
          const expanded = !query && category === name;
          const installed = entries.filter(pack => pack.state === "installed").length;
          const failed = entries.filter(pack => jobs[packKey(pack.pack_id, pack.version)]?.error || pack.state === "broken").length;
          const running = entries.filter(pack => {
            const job = jobs[packKey(pack.pack_id, pack.version)];
            return pack.state === "downloading" || (job && !job.error);
          }).length;
          return <button key={name} className="app-button" type="button" aria-expanded={expanded}
            onClick={() => { setCategory(expanded ? "" : name); setSearch(""); setPage(0); }}>
            <strong>{expanded ? "▾" : "▸"} {name} · {entries.length} 个</strong>
            <span>已安装 {installed} · {formatPackBytes(entries.reduce((n, pack) => n + pack.bytes, 0))}</span>
            {running > 0 && <span role="status">{running} 个处理中</span>}
            {failed > 0 && <span role="alert">{failed} 个失败</span>}
          </button>;
        })}
      </div>
      <div className="motion-resource-toolbar">
        <TextInput type="search" placeholder="搜索全部资源包" aria-label="搜索全部资源包" value={search}
          onChange={event => { setSearch(event.target.value); setPage(0); }} />
        {(query || category) && <span role="status">{query ? "搜索结果" : category} · {matches.length} 个</span>}
        {pages > 1 && <>
          <button type="button" className="app-button" disabled={!current} onClick={() => setPage(current - 1)}>上一页</button>
          <span>{current + 1} / {pages}</span>
          <button type="button" className="app-button" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>下一页</button>
        </>}
      </div>
      {!query && !category ? <p role="status">请选择上方分类，或搜索全部资源包。</p> : null}
      {query && matches.length === 0 ? <p role="status">没有匹配的资源包。</p> : null}
      {matches.length > 0 && <ul className="resource-pack-list">
      {matches.slice(current * pageSize, (current + 1) * pageSize).map(pack => {
        const key = packKey(pack.pack_id, pack.version);
        const hint = hints.get(key);
        const job = jobs[key];
        const busy = Boolean(job && !job.error) || pack.state === "downloading";
        const received = job?.received ?? pack.received_bytes ?? 0;
        return <li key={key} className="motion-resource-card">
          <div className="motion-resource-toolbar">
            <strong>{pack.pack_id}</strong>
            <span className="motion-resource-meta">{pack.kind} · {pack.version} · {formatPackBytes(pack.bytes)}</span>
            <span>{job?.error ? "操作失败" : job ? (job.phase === "importing" ? "导入中" : "下载中") : stateLabel[pack.state]}</span>
          </div>
          {hint?.local_only ? <p className="motion-resource-meta">{hint.hint}</p> : null}
          {busy ? <p className="motion-resource-meta">
            <progress max={pack.bytes} value={received || undefined} />
            {" "}{formatPackBytes(received)} / {formatPackBytes(pack.bytes)}
          </p> : null}
          {pack.state !== "installed" ? <div className="motion-resource-links">
            {!hint?.local_only ? <button type="button" className="app-button is-primary"
              disabled={busy}
              onClick={() => void startDownload(pack.pack_id, pack.version, pack.bytes)}>
              {pack.state === "broken" ? "重新下载" : "下载"}（{formatPackBytes(pack.bytes)}）
            </button> : null}
            {busy ? <button type="button" className="app-button" onClick={() => aborts.current.get(key)?.abort()}>取消</button> : null}
            <label className="app-button">导入本地 zip
              <input type="file" accept=".zip,application/zip" hidden disabled={busy}
                onChange={event => {
                  const file = event.target.files?.[0];
                  if (file) void startImport(pack.pack_id, pack.version, file, pack.bytes);
                  event.target.value = "";
                }} />
            </label>
          </div> : null}
          {job?.error ? <p role="alert">{job.error} 若当前离线，请导入本地 zip。</p> : null}
          {pack.state !== "installed" && !hint?.local_only && !job?.error ? <p className="motion-resource-meta">{hint?.hint ?? "下载失败时可导入本地 zip。"}</p> : null}
        </li>;
      })}
    </ul>}</> : <p>当前没有需要按需下载的资源包。</p>}
    <div className="motion-resource-links">
      <button type="button" className="app-button" disabled={cleanup.isPending} onClick={() => cleanup.mutate()}>
        {cleanup.isPending ? "正在清理…" : "清理未引用缓存"}
      </button>
    </div>
    {cleanup.data ? <p role="status">已清理 {cleanup.data.removed.length} 项，保留 {cleanup.data.kept} 个目录项。</p> : null}
    {cleanup.error ? <p role="alert">{cleanup.error.message}</p> : null}
    {saveMirror.error ? <p role="alert">{saveMirror.error.message}</p> : null}
  </section>;
}
