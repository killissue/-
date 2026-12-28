import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "./control-auth";
import {
  MEDIA_PROVIDER_PRESETS,
  MEDIA_PROVIDER_PRESET_LIST,
  type MediaProviderPresetId,
} from "../../shared/media-provider";

type ProviderStatus = {
  configured: boolean;
  api_key_set: boolean;
  base_url_set: boolean;
  base_url_host: string | null;
  source: "env" | "file" | "mixed" | "unset";
  provider: { id: string; supported_conditioning: string[]; max_duration_sec: number };
  enabled: boolean;
  preset: MediaProviderPresetId;
  base_url: string;
  model: string;
  daily_budget_usd: number;
  estimated_cost_per_clip_usd: number;
  max_concurrency: number;
  has_api_key: boolean;
  api_key_source: "env" | "secrets-file" | "none";
  api_key_masked: string | null;
  masked_api_key: string | null;
  daily_spend_usd: number;
  active_jobs: number;
  readiness: "ready" | "unconfigured" | "disabled" | "degraded";
  readiness_detail: string;
};

const READINESS_LABELS: Record<ProviderStatus["readiness"], string> = {
  ready: "已就绪",
  unconfigured: "未配置",
  disabled: "已禁用",
  degraded: "配置异常",
};

async function readStatus(): Promise<ProviderStatus> {
  const response = await apiFetch("/api/video-provider");
  const payload = await response.json() as { ok: boolean; data?: ProviderStatus; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "无法读取外部视频模型状态");
  return payload.data;
}

async function postProvider(body: Record<string, unknown>): Promise<ProviderStatus> {
  const response = await apiFetch("/api/video-provider", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json() as { ok: boolean; data?: ProviderStatus; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "保存失败");
  return payload.data;
}

export function VideoProviderSettings() {
  const client = useQueryClient();
  const status = useQuery({ queryKey: ["video-provider"], queryFn: readStatus });
  const data = status.data;

  const [enabled, setEnabled] = useState(false);
  const [preset, setPreset] = useState<MediaProviderPresetId>("disabled");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [dailyBudget, setDailyBudget] = useState("10");
  const [maxConcurrency, setMaxConcurrency] = useState("2");
  const [apiKey, setApiKey] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [notice, setNotice] = useState("");
  const [localError, setLocalError] = useState("");

  useEffect(() => {
    if (!data) return;
    setEnabled(data.enabled);
    setPreset(data.preset);
    setBaseUrl(data.base_url);
    setModel(data.model);
    setDailyBudget(String(data.daily_budget_usd));
    setMaxConcurrency(String(data.max_concurrency));
    if (data.preset === "custom-http") setShowAdvanced(true);
  }, [data]);

  const refresh = () => void client.invalidateQueries({ queryKey: ["video-provider"] });

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => postProvider(body),
    onSuccess: (saved) => {
      setApiKey("");
      setLocalError("");
      setNotice(saved.readiness === "ready" ? "已保存。密钥只留在本机 0o600 文件或环境变量中。" : `已保存：${saved.readiness_detail}`);
      refresh();
    },
  });

  const test = useMutation({
    mutationFn: async () => {
      const response = await apiFetch("/api/video-provider", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data?.readiness === "ready" ? { probe: true } : { test: true }),
      });
      const payload = await response.json() as { ok: boolean; data?: { ok: boolean; error: string | null; probe?: { detail: string } }; error?: string };
      if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "检测失败");
      return payload.data;
    },
    onSuccess: (result) => {
      setNotice(result.ok
        ? (result.probe ? `连接测试通过：${result.probe.detail}` : "地址可解析，配置状态正常。")
        : (result.error || "检测未通过"));
    },
  });

  const changePreset = (next: MediaProviderPresetId) => {
    setPreset(next);
    if (next === "disabled") {
      setEnabled(false);
      return;
    }
    const meta = MEDIA_PROVIDER_PRESETS[next];
    if (meta.default_base_url) setBaseUrl(meta.default_base_url);
    if (meta.default_model) setModel(meta.default_model);
    if (next === "custom-http") setShowAdvanced(true);
    if (!enabled) setEnabled(true);
  };

  const handleSave = () => {
    const budget = Number(dailyBudget);
    const concurrency = Number(maxConcurrency);
    if (!Number.isFinite(budget) || budget < 0) {
      setLocalError("每日预算上限必须为不小于 0 的数字");
      return;
    }
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 5) {
      setLocalError("最大并发数必须为 1 到 5 之间的整数");
      return;
    }
    save.mutate({
      enabled: preset === "disabled" ? false : enabled,
      preset,
      base_url: baseUrl.trim(),
      model: model.trim(),
      daily_budget_usd: budget,
      max_concurrency: concurrency,
      ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
    });
  };

  const busy = status.isPending || save.isPending;
  const masked = data?.masked_api_key ?? data?.api_key_masked ?? null;
  const keyPlaceholder = data?.has_api_key
    ? `已配置${masked ? `（${masked}）` : ""}，留空保持不变`
    : "输入 API Key（仅存于本机 0o600 密钥文件）";
  const showEndpointFields = showAdvanced || preset === "custom-http";

  return (
    <section className="settings-card" aria-labelledby="video-provider-title">
      <h3 id="video-provider-title">外部视频模型</h3>
      <p>可选。密钥只提交到本机 0o600 文件或环境变量，界面只显示掩码，不会回显明文。</p>
      <p role="status">
        状态：{data ? `${READINESS_LABELS[data.readiness] ?? data.readiness} · ${data.readiness_detail}` : "读取中…"}
        {data?.api_key_set ? " · 密钥已写入" : " · 密钥未写入"}
        {data?.base_url_host ? ` · ${data.base_url_host}` : ""}
        {data?.source && data.source !== "unset" ? ` · 来源 ${data.source}` : ""}
        {data ? ` · 今日已计 $${data.daily_spend_usd.toFixed(2)} / 活跃任务 ${data.active_jobs}` : ""}
      </p>
      {data ? <p>支持的条件：{data.provider.supported_conditioning.join("、")} · 最长 {data.provider.max_duration_sec} 秒</p> : null}
      <label className="settings-row">
        <span><strong>启用外部视频模型</strong><small>开启后，高动态角色表演等需求的路线建议会识别图生视频路线已就绪。</small></span>
        <input aria-label="启用外部视频模型" type="checkbox" disabled={busy || preset === "disabled"} checked={enabled && preset !== "disabled"} onChange={event => setEnabled(event.target.checked)} />
      </label>
      <label className="settings-row">
        <span><strong>供应商预设</strong><small>选择预设会自动填入推荐地址与默认模型。</small></span>
        <select aria-label="外部视频供应商预设" disabled={busy} value={preset} onChange={event => changePreset(event.target.value as MediaProviderPresetId)}>
          {MEDIA_PROVIDER_PRESET_LIST.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {preset !== "disabled" ? (
        <>
          <label className="settings-row">
            <span><strong>API 密钥</strong><small>只写不读；保存后立即清空输入框。</small></span>
            <input aria-label="外部视频模型密钥" type="password" value={apiKey} placeholder={keyPlaceholder} onChange={event => setApiKey(event.target.value)} autoComplete="new-password" disabled={busy} />
          </label>
          <label className="settings-row">
            <span><strong>每日预算上限（USD）</strong><small>按北京时间自然日滚动；设为 0 表示禁止自动提交计费任务。</small></span>
            <input aria-label="每日预算上限" type="number" min={0} max={10000} step={0.5} value={dailyBudget} onChange={event => setDailyBudget(event.target.value)} disabled={busy} />
          </label>
          <label className="settings-row">
            <span><strong>最大并发数</strong><small>同时在途的外部视频任务上限（1–5）。</small></span>
            <input aria-label="外部视频最大并发数" type="number" min={1} max={5} step={1} value={maxConcurrency} onChange={event => setMaxConcurrency(event.target.value)} disabled={busy} />
          </label>
          {showEndpointFields ? (
            <>
              <label className="settings-row">
                <span><strong>HTTPS 接口地址</strong><small>仅允许公网 https:// 端点，不会写入浏览器存储或项目数据库。</small></span>
                <input aria-label="外部视频模型地址" value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://video.example/v1" autoComplete="off" disabled={busy} />
              </label>
              <label className="settings-row">
                <span><strong>默认模型</strong><small>提交任务时默认使用的模型标识。</small></span>
                <input aria-label="外部视频默认模型" value={model} onChange={event => setModel(event.target.value)} placeholder="例如 sora-2 / kling-v2-master" autoComplete="off" disabled={busy} />
              </label>
            </>
          ) : null}
        </>
      ) : null}
      <div className="settings-row">
        <button type="button" className="app-button is-primary" disabled={busy} onClick={handleSave}>
          {save.isPending ? "正在保存…" : "保存"}
        </button>
        <button type="button" className="app-button" disabled={test.isPending} onClick={() => test.mutate()}>
          {test.isPending ? "正在检测…" : "测试连接"}
        </button>
        {preset !== "disabled" && preset !== "custom-http" ? (
          <button type="button" className="app-button" disabled={busy} onClick={() => setShowAdvanced(value => !value)}>
            {showAdvanced ? "收起地址与模型" : "修改地址与模型"}
          </button>
        ) : null}
        {data?.api_key_source === "secrets-file" ? (
          <button type="button" className="app-button" disabled={busy} onClick={() => save.mutate({ clear_api_key: true })}>
            清除本地密钥
          </button>
        ) : null}
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {localError || save.error || test.error || status.error ? <p role="alert">{String(localError || save.error || test.error || status.error)}</p> : null}
    </section>
  );
}
