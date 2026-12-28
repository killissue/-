import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "./control-auth";

type ProviderStatus = {
  configured: boolean;
  api_key_set: boolean;
  base_url_set: boolean;
  base_url_host: string | null;
  source: "env" | "file" | "mixed" | "unset";
  provider: { id: string; supported_conditioning: string[]; max_duration_sec: number };
};

async function readStatus(): Promise<ProviderStatus> {
  const response = await apiFetch("/api/video-provider");
  const payload = await response.json() as { ok: boolean; data?: ProviderStatus; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "无法读取外部视频模型状态");
  return payload.data;
}

export function VideoProviderSettings() {
  const client = useQueryClient();
  const status = useQuery({ queryKey: ["video-provider"], queryFn: readStatus });
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [notice, setNotice] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      const response = await apiFetch("/api/video-provider", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
          ...(baseUrl.trim() ? { base_url: baseUrl.trim() } : {}),
        }),
      });
      const payload = await response.json() as { ok: boolean; data?: ProviderStatus; error?: string };
      if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "保存失败");
      return payload.data;
    },
    onSuccess: (data) => {
      setApiKey("");
      setNotice(data.configured ? "已保存。密钥只留在本机权限文件或环境变量中。" : "已更新配置状态。");
      void client.invalidateQueries({ queryKey: ["video-provider"] });
    },
  });
  const test = useMutation({
    mutationFn: async () => {
      const response = await apiFetch("/api/video-provider", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ test: true }),
      });
      const payload = await response.json() as { ok: boolean; data?: { ok: boolean; error: string | null }; error?: string };
      if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "检测失败");
      return payload.data;
    },
    onSuccess: (data) => setNotice(data.ok ? "地址可解析，配置状态正常。" : (data.error || "检测未通过")),
  });
  const data = status.data;
  return (
    <section className="settings-card" aria-labelledby="video-provider-title">
      <h3 id="video-provider-title">外部视频模型</h3>
      <p>可选。密钥只提交到本机 0o600 文件或环境变量，界面只显示已配置 / 未配置，不会回显明文。</p>
      <p role="status">
        状态：{data?.configured ? "已配置" : "未配置"}
        {data?.api_key_set ? " · 密钥已写入" : " · 密钥未写入"}
        {data?.base_url_host ? ` · ${data.base_url_host}` : ""}
        {data?.source && data.source !== "unset" ? ` · 来源 ${data.source}` : ""}
      </p>
      {data ? <p>支持的条件：{data.provider.supported_conditioning.join("、")} · 最长 {data.provider.max_duration_sec} 秒</p> : null}
      <label className="settings-row">
        <span><strong>HTTPS 接口地址</strong><small>不会写入浏览器存储或项目数据库。</small></span>
        <input aria-label="外部视频模型地址" value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://video.example/v1" autoComplete="off" />
      </label>
      <label className="settings-row">
        <span><strong>API 密钥</strong><small>保存后立即清空输入框。</small></span>
        <input aria-label="外部视频模型密钥" type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} autoComplete="new-password" />
      </label>
      <div className="settings-row">
        <button type="button" className="app-button is-primary" disabled={save.isPending || (!apiKey.trim() && !baseUrl.trim())} onClick={() => save.mutate()}>
          {save.isPending ? "正在保存…" : "保存外部视频配置"}
        </button>
        <button type="button" className="app-button" disabled={test.isPending} onClick={() => test.mutate()}>
          {test.isPending ? "正在检测…" : "检测连接"}
        </button>
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {save.error || test.error || status.error ? <p role="alert">{String(save.error || test.error || status.error)}</p> : null}
    </section>
  );
}
