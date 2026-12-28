import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "./api";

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

export function useResourcePacks(enabled = true) {
  return useQuery({
    queryKey: ["resource-packs"],
    enabled,
    queryFn: () => api.listResourcePacks({}),
  });
}

export function usePackDistribution(enabled = true) {
  return useQuery({
    queryKey: ["pack-distribution"],
    enabled,
    queryFn: () => api.getPackDistribution({}),
  });
}

async function importLocalPack(pack_id: string, version: string, file: File) {
  const body = new FormData();
  body.set("pack_id", pack_id);
  body.set("version", version);
  body.set("file", file);
  const response = await fetch("/api/pack-import", {
    method: "POST",
    headers: { "X-Director-Client": "local" },
    body,
  });
  const payload = await response.json() as { ok: boolean; error?: string };
  if (!response.ok || !payload.ok) throw new Error(payload.error || "资源包导入失败");
}

export function MissingPackCard({
  title, pack_id, version, bytes, state, onInstalled,
}: {
  title: string; pack_id: string; version: string; bytes: number; state: keyof typeof stateLabel; onInstalled?: () => void;
}) {
  const client = useQueryClient();
  const download = useMutation({
    mutationFn: () => api.ensurePack({ pack_id, version }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["resource-packs"] });
      await client.invalidateQueries({ queryKey: ["design-resource-catalog"] });
      onInstalled?.();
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
    <label className="app-button">导入本地 zip
      <input type="file" accept=".zip,application/zip" hidden disabled={localImport.isPending}
        onChange={event => { const file = event.target.files?.[0]; if (file) localImport.mutate(file); event.target.value = ""; }} />
    </label>
    <p className="motion-resource-meta">离线或下载失败时，请导入与清单 SHA-256 一致的本地 zip。导入仅保存在本机。</p>
    {download.error ? <p role="alert">{download.error.message}</p> : null}
    {localImport.error ? <p role="alert">{localImport.error.message}</p> : null}
  </div>;
}

export function ResourcePackPanel({ compact = false }: { compact?: boolean }) {
  const packs = useResourcePacks();
  const distribution = usePackDistribution();
  const client = useQueryClient();
  const [mirror, setMirror] = useState("");
  const download = useMutation({
    mutationFn: (input: { pack_id: string; version: string }) => api.ensurePack(input),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["resource-packs"] });
      await client.invalidateQueries({ queryKey: ["design-resource-catalog"] });
    },
  });
  const localImport = useMutation({
    mutationFn: (input: { pack_id: string; version: string; file: File }) => importLocalPack(input.pack_id, input.version, input.file),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["resource-packs"] });
      await client.invalidateQueries({ queryKey: ["design-resource-catalog"] });
    },
  });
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
  if (packs.isPending) return <p role="status">正在读取资源包…</p>;
  if (packs.isError) return <p role="alert">无法读取资源包目录。{packs.error.message}</p>;
  const items = packs.data?.packs ?? [];
  const source = distribution.data;
  const hints = new Map((source?.packs ?? []).map(pack => [pack.pack_id + "@" + pack.version, pack]));
  return <section className="resource-pack-panel" aria-label="资源包缓存">
    {!compact && <h3>可下载资源包</h3>}
    <p className="motion-resource-meta">三维模型、图片、音频等大体量素材按需下载到本机数据目录，不占用工程仓库。清单只保存相对路径，下载源可换成镜像。</p>
    {source ? <p className="motion-resource-meta">当前下载源：{source.base_url}（{source.source === "default" ? "默认 GitHub Releases" : source.source === "env" ? "环境变量 FORMA_PACK_BASE_URL" : source.source === "settings" ? "本机设置" : "运行时覆盖"}）</p> : null}
    {!compact ? <form className="motion-resource-toolbar" onSubmit={event => { event.preventDefault(); saveMirror.mutate(mirror.trim() || null); }}>
      <label>镜像或自定义源
        <input value={mirror} onChange={event => setMirror(event.target.value)} placeholder={source?.default_base_url ?? "https://github.com/killissue/forma/releases/download/packs-v1/"} />
      </label>
      <button type="submit" className="app-button" disabled={saveMirror.isPending}>{saveMirror.isPending ? "正在保存…" : "保存下载源"}</button>
      <button type="button" className="app-button" disabled={saveMirror.isPending} onClick={() => saveMirror.mutate(null)}>恢复默认源</button>
    </form> : null}
    {items.length ? <ul className="resource-pack-list">
      {items.map(pack => {
        const hint = hints.get(pack.pack_id + "@" + pack.version);
        return <li key={pack.pack_id + "@" + pack.version} className="motion-resource-card">
          <div className="motion-resource-toolbar">
            <strong>{pack.pack_id}</strong>
            <span className="motion-resource-meta">{pack.kind} · {pack.version} · {formatPackBytes(pack.bytes)}</span>
            <span>{stateLabel[pack.state]}</span>
          </div>
          {hint?.local_only ? <p className="motion-resource-meta">{hint.hint}</p> : null}
          {pack.state !== "installed" ? <div className="motion-resource-links">
            {!hint?.local_only ? <button type="button" className="app-button is-primary"
              disabled={download.isPending || pack.state === "downloading"}
              onClick={() => download.mutate({ pack_id: pack.pack_id, version: pack.version })}>
              {pack.state === "broken" ? "重新下载" : "下载"}（{formatPackBytes(pack.bytes)}）
            </button> : null}
            <label className="app-button">导入本地 zip
              <input type="file" accept=".zip,application/zip" hidden disabled={localImport.isPending}
                onChange={event => {
                  const file = event.target.files?.[0];
                  if (file) localImport.mutate({ pack_id: pack.pack_id, version: pack.version, file });
                  event.target.value = "";
                }} />
            </label>
          </div> : null}
          {pack.state !== "installed" && download.error ? <p className="motion-resource-meta">{hint?.hint ?? "下载失败时可导入本地 zip。"}</p> : null}
        </li>;
      })}
    </ul> : <p>当前没有需要按需下载的资源包。</p>}
    <div className="motion-resource-links">
      <button type="button" className="app-button" disabled={cleanup.isPending} onClick={() => cleanup.mutate()}>
        {cleanup.isPending ? "正在清理…" : "清理未引用缓存"}
      </button>
    </div>
    {cleanup.data ? <p role="status">已清理 {cleanup.data.removed.length} 项，保留 {cleanup.data.kept} 个目录项。</p> : null}
    {download.error ? <p role="alert">{download.error.message} 若当前离线，请导入本地 zip。</p> : null}
    {localImport.error ? <p role="alert">{localImport.error.message}</p> : null}
    {cleanup.error ? <p role="alert">{cleanup.error.message}</p> : null}
    {saveMirror.error ? <p role="alert">{saveMirror.error.message}</p> : null}
  </section>;
}
