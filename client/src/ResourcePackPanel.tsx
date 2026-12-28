import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
  return <div className="missing-pack-card" role="status">
    <p><strong>{title}</strong> 的资源包尚未就绪。</p>
    <p className="motion-resource-meta">{pack_id}@{version} · {formatPackBytes(bytes)} · {stateLabel[state]}</p>
    <button type="button" className="app-button is-primary" disabled={download.isPending || state === "downloading"}
      onClick={() => download.mutate()}>
      {download.isPending || state === "downloading" ? "正在下载…" : "下载资源包（" + formatPackBytes(bytes) + "）"}
    </button>
    {download.error ? <p role="alert">{download.error.message}</p> : null}
  </div>;
}

export function ResourcePackPanel({ compact = false }: { compact?: boolean }) {
  const packs = useResourcePacks();
  const client = useQueryClient();
  const download = useMutation({
    mutationFn: (input: { pack_id: string; version: string }) => api.ensurePack(input),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["resource-packs"] });
      await client.invalidateQueries({ queryKey: ["design-resource-catalog"] });
    },
  });
  const cleanup = useMutation({
    mutationFn: () => api.cleanupResourcePacks({}),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ["resource-packs"] }); },
  });
  if (packs.isPending) return <p role="status">正在读取资源包…</p>;
  if (packs.isError) return <p role="alert">无法读取资源包目录。{packs.error.message}</p>;
  const items = packs.data?.packs ?? [];
  return <section className="resource-pack-panel" aria-label="资源包缓存">
    {!compact && <h3>可下载资源包</h3>}
    <p className="motion-resource-meta">三维模型、图片、音频等大体量素材按需下载到本机数据目录，不占用工程仓库。</p>
    {items.length ? <ul className="resource-pack-list">
      {items.map(pack => <li key={pack.pack_id + "@" + pack.version} className="motion-resource-card">
        <div className="motion-resource-toolbar">
          <strong>{pack.pack_id}</strong>
          <span className="motion-resource-meta">{pack.kind} · {pack.version} · {formatPackBytes(pack.bytes)}</span>
          <span>{stateLabel[pack.state]}</span>
        </div>
        {pack.state !== "installed" ? <button type="button" className="app-button is-primary"
          disabled={download.isPending || pack.state === "downloading"}
          onClick={() => download.mutate({ pack_id: pack.pack_id, version: pack.version })}>
          {pack.state === "broken" ? "重新下载" : "下载"}（{formatPackBytes(pack.bytes)}）
        </button> : null}
      </li>)}
    </ul> : <p>当前没有需要按需下载的资源包。</p>}
    <div className="motion-resource-links">
      <button type="button" className="app-button" disabled={cleanup.isPending} onClick={() => cleanup.mutate()}>
        {cleanup.isPending ? "正在清理…" : "清理未引用缓存"}
      </button>
    </div>
    {cleanup.data ? <p role="status">已清理 {cleanup.data.removed.length} 项，保留 {cleanup.data.kept} 个目录项。</p> : null}
    {download.error ? <p role="alert">{download.error.message}</p> : null}
    {cleanup.error ? <p role="alert">{cleanup.error.message}</p> : null}
  </section>;
}
