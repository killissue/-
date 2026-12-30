import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "./control-auth";
import {
  AUDIO_PROVIDER_PRESETS,
  IMAGE_PROVIDER_PRESETS,
  MEDIA_PROVIDER_PRESETS,
  MEDIA_PROVIDER_PRESET_LIST,
  AUDIO_PROVIDER_PRESET_LIST,
  IMAGE_PROVIDER_PRESET_LIST,
  type MediaProviderPresetId,
  type SyncMediaPresetId,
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

type SyncStatus = {
  configured: boolean;
  enabled: boolean;
  preset: SyncMediaPresetId;
  base_url: string;
  model: string;
  voice?: string;
  size?: string;
  quality?: string;
  response_format: string;
  speed?: number;
  timeout_sec: number;
  max_concurrency: number;
  daily_request_budget: number;
  session_request_budget: number;
  submit_path: string;
  has_api_key: boolean;
  api_key_source: "env" | "secrets-file" | "none";
  api_key_masked: string | null;
  masked_api_key: string | null;
  daily_requests: number;
  session_requests: number;
  active_jobs: number;
  readiness: "ready" | "unconfigured" | "disabled" | "degraded";
  readiness_detail: string;
  api_key_set: boolean;
  base_url_host: string | null;
};

const READINESS_LABELS: Record<ProviderStatus["readiness"], string> = {
  ready: "已就绪",
  unconfigured: "未配置",
  disabled: "已禁用",
  degraded: "配置异常",
};

const TABS = [
  { id: "video", label: "视频" },
  { id: "audio", label: "配音" },
  { id: "image", label: "图片" },
] as const;

type TabId = (typeof TABS)[number]["id"];

async function readJson<T>(path: string, fallback: string): Promise<T> {
  const response = await apiFetch(path);
  const payload = await response.json() as { ok: boolean; data?: T; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || fallback);
  return payload.data;
}

async function postJson<T>(path: string, body: Record<string, unknown>, fallback: string): Promise<T> {
  const response = await apiFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json() as { ok: boolean; data?: T; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || fallback);
  return payload.data;
}

async function readStatus(): Promise<ProviderStatus> {
  return readJson("/api/video-provider", "无法读取外部视频模型状态");
}

async function postProvider(body: Record<string, unknown>): Promise<ProviderStatus> {
  return postJson("/api/video-provider", body, "保存失败");
}

function VideoTab() {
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
    : "输入 API Key（仅存本机）";
  const showEndpointFields = showAdvanced || preset === "custom-http";

  return (
    <div>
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
      <div className="media-provider-actions">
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
    </div>
  );
}

function SyncTab({ modality }: { modality: "audio" | "image" }) {
  const client = useQueryClient();
  const path = modality === "audio" ? "/api/audio-provider" : "/api/image-provider";
  const queryKey = modality === "audio" ? "audio-provider" : "image-provider";
  const noun = modality === "audio" ? "配音" : "图片";
  const presets = modality === "audio" ? AUDIO_PROVIDER_PRESET_LIST : IMAGE_PROVIDER_PRESET_LIST;
  const presetMap = modality === "audio" ? AUDIO_PROVIDER_PRESETS : IMAGE_PROVIDER_PRESETS;
  const status = useQuery({
    queryKey: [queryKey],
    queryFn: () => readJson<SyncStatus>(path, `无法读取外部${noun}状态`),
  });
  const data = status.data;

  const [enabled, setEnabled] = useState(false);
  const [preset, setPreset] = useState<SyncMediaPresetId>("disabled");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [voice, setVoice] = useState("alloy");
  const [size, setSize] = useState("1024x1024");
  const [quality, setQuality] = useState("standard");
  const [format, setFormat] = useState(modality === "audio" ? "mp3" : "b64_json");
  const [dailyBudget, setDailyBudget] = useState("50");
  const [sessionBudget, setSessionBudget] = useState("20");
  const [maxConcurrency, setMaxConcurrency] = useState("2");
  const [submitPath, setSubmitPath] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [notice, setNotice] = useState("");
  const [localError, setLocalError] = useState("");

  useEffect(() => {
    if (!data) return;
    setEnabled(data.enabled);
    setPreset(data.preset);
    setBaseUrl(data.base_url);
    setModel(data.model);
    if (data.voice) setVoice(data.voice);
    if (data.size) setSize(data.size);
    if (data.quality) setQuality(data.quality);
    setFormat(data.response_format);
    setDailyBudget(String(data.daily_request_budget));
    setSessionBudget(String(data.session_request_budget));
    setMaxConcurrency(String(data.max_concurrency));
    setSubmitPath(data.submit_path ?? "");
  }, [data]);

  const refresh = () => void client.invalidateQueries({ queryKey: [queryKey] });

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => postJson<SyncStatus>(path, body, "保存失败"),
    onSuccess: (saved) => {
      setApiKey("");
      setLocalError("");
      setNotice(saved.readiness === "ready" ? "已保存。密钥只留在本机 0o600 文件或环境变量中。" : `已保存：${saved.readiness_detail}`);
      refresh();
    },
  });

  const test = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(path, {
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

  const changePreset = (next: SyncMediaPresetId) => {
    setPreset(next);
    if (next === "disabled") {
      setEnabled(false);
      return;
    }
    const meta = presetMap[next];
    if (meta.default_base_url) setBaseUrl(meta.default_base_url);
    if (meta.default_model) setModel(meta.default_model);
    if (!enabled) setEnabled(true);
  };

  const handleSave = () => {
    const budget = Number(dailyBudget);
    const session = Number(sessionBudget);
    const concurrency = Number(maxConcurrency);
    if (!Number.isInteger(budget) || budget < 0) {
      setLocalError("每日请求上限必须为不小于 0 的整数");
      return;
    }
    if (!Number.isInteger(session) || session < 0) {
      setLocalError("本会话请求上限必须为不小于 0 的整数");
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
      daily_request_budget: budget,
      session_request_budget: session,
      max_concurrency: concurrency,
      response_format: format,
      ...(modality === "audio" ? { voice: voice.trim() } : { size: size.trim(), quality }),
      ...(preset === "custom-http" && submitPath.trim() ? { submit_path: submitPath.trim() } : {}),
      ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
    });
  };

  const busy = status.isPending || save.isPending;
  const masked = data?.masked_api_key ?? data?.api_key_masked ?? null;
  const keyPlaceholder = data?.has_api_key
    ? `已配置${masked ? `（${masked}）` : ""}，留空保持不变`
    : "输入 API Key（仅存本机）";
  const envHint = modality === "audio" ? "FORMA_TTS_API_KEY" : "FORMA_IMAGE_API_KEY";

  return (
    <div>
      <p>可选。默认关闭，不会向外发送请求。密钥只提交到本机 0o600 文件或环境变量 {envHint}，界面只显示掩码。</p>
      <p role="status">
        状态：{data ? `${READINESS_LABELS[data.readiness] ?? data.readiness} · ${data.readiness_detail}` : "读取中…"}
        {data?.api_key_set ? " · 密钥已写入" : " · 密钥未写入"}
        {data?.api_key_source && data.api_key_source !== "none" ? ` · 来源 ${data.api_key_source}` : ""}
        {data?.base_url_host ? ` · ${data.base_url_host}` : ""}
        {data ? ` · 今日 ${data.daily_requests}/${data.daily_request_budget} · 本会话 ${data.session_requests}/${data.session_request_budget} · 活跃 ${data.active_jobs}` : ""}
      </p>
      <label className="settings-row">
        <span><strong>启用外部{noun}</strong><small>关闭时保持纯本地路线，不会产生外呼。</small></span>
        <input aria-label={`启用外部${noun}`} type="checkbox" disabled={busy || preset === "disabled"} checked={enabled && preset !== "disabled"} onChange={event => setEnabled(event.target.checked)} />
      </label>
      <label className="settings-row">
        <span><strong>供应商模式</strong><small>仅支持关闭、OpenAI 兼容与自定义 HTTPS 端点。</small></span>
        <select aria-label={`外部${noun}供应商模式`} disabled={busy} value={preset} onChange={event => changePreset(event.target.value as SyncMediaPresetId)}>
          {presets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {preset !== "disabled" ? (
        <>
          <label className="settings-row">
            <span><strong>API 密钥</strong><small>只写不读；保存后立即清空输入框。</small></span>
            <input aria-label={`外部${noun}密钥`} type="password" value={apiKey} placeholder={keyPlaceholder} onChange={event => setApiKey(event.target.value)} autoComplete="new-password" disabled={busy} />
          </label>
          {modality === "audio" ? (
            <>
              <label className="settings-row">
                <span><strong>默认音色</strong><small>提交配音时默认使用的 voice。</small></span>
                <input aria-label="外部配音默认音色" value={voice} onChange={event => setVoice(event.target.value)} placeholder="alloy" autoComplete="off" disabled={busy} />
              </label>
              <label className="settings-row">
                <span><strong>音频格式</strong><small>仅接受 mp3 / wav / ogg / flac，下载后按文件头复核。</small></span>
                <select aria-label="外部配音音频格式" disabled={busy} value={format} onChange={event => setFormat(event.target.value)}>
                  <option value="mp3">mp3</option>
                  <option value="wav">wav</option>
                  <option value="ogg">ogg</option>
                  <option value="flac">flac</option>
                </select>
              </label>
            </>
          ) : (
            <>
              <label className="settings-row">
                <span><strong>默认尺寸</strong><small>例如 1024x1024。生成后按文件头核对边长不超过 4096px。</small></span>
                <input aria-label="外部图片默认尺寸" value={size} onChange={event => setSize(event.target.value)} placeholder="1024x1024" autoComplete="off" disabled={busy} />
              </label>
              <label className="settings-row">
                <span><strong>返回格式</strong><small>url 结果仍会按公网 HTTPS 规则下载并校验。</small></span>
                <select aria-label="外部图片返回格式" disabled={busy} value={format} onChange={event => setFormat(event.target.value)}>
                  <option value="b64_json">b64_json</option>
                  <option value="url">url</option>
                </select>
              </label>
            </>
          )}
          <label className="settings-row">
            <span><strong>每日请求上限</strong><small>按北京时间自然日滚动；设为 0 表示禁止自动提交。</small></span>
            <input aria-label={`外部${noun}每日请求上限`} type="number" min={0} max={10000} step={1} value={dailyBudget} onChange={event => setDailyBudget(event.target.value)} disabled={busy} />
          </label>
          <label className="settings-row">
            <span><strong>本会话请求上限</strong><small>防止循环调用耗尽额度。</small></span>
            <input aria-label={`外部${noun}本会话请求上限`} type="number" min={0} max={1000} step={1} value={sessionBudget} onChange={event => setSessionBudget(event.target.value)} disabled={busy} />
          </label>
          <label className="settings-row">
            <span><strong>最大并发数</strong><small>同时在途请求上限（1–5）。</small></span>
            <input aria-label={`外部${noun}最大并发数`} type="number" min={1} max={5} step={1} value={maxConcurrency} onChange={event => setMaxConcurrency(event.target.value)} disabled={busy} />
          </label>
          <label className="settings-row">
            <span><strong>HTTPS 接口地址</strong><small>仅允许公网 https:// 端点。</small></span>
            <input aria-label={`外部${noun}接口地址`} value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://api.example/v1" autoComplete="off" disabled={busy} />
          </label>
          <label className="settings-row">
            <span><strong>默认模型</strong><small>提交时默认使用的模型标识。</small></span>
            <input aria-label={`外部${noun}默认模型`} value={model} onChange={event => setModel(event.target.value)} placeholder={modality === "audio" ? "tts-1" : "dall-e-3"} autoComplete="off" disabled={busy} />
          </label>
          {preset === "custom-http" ? (
            <label className="settings-row">
              <span><strong>提交路径</strong><small>留空则使用 {modality === "audio" ? "/audio/speech" : "/images/generations"}。</small></span>
              <input aria-label={`外部${noun}提交路径`} value={submitPath} onChange={event => setSubmitPath(event.target.value)} placeholder={modality === "audio" ? "/audio/speech" : "/images/generations"} autoComplete="off" disabled={busy} />
            </label>
          ) : null}
        </>
      ) : null}
      <div className="media-provider-actions">
        <button type="button" className="app-button is-primary" disabled={busy} onClick={handleSave}>
          {save.isPending ? "正在保存…" : "保存"}
        </button>
        <button type="button" className="app-button" disabled={test.isPending} onClick={() => test.mutate()}>
          {test.isPending ? "正在检测…" : "测试连接"}
        </button>
        {data?.api_key_source === "secrets-file" ? (
          <button type="button" className="app-button" disabled={busy} onClick={() => save.mutate({ clear_api_key: true })}>
            清除本地密钥
          </button>
        ) : null}
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {localError || save.error || test.error || status.error ? <p role="alert">{String(localError || save.error || test.error || status.error)}</p> : null}
    </div>
  );
}

export function VideoProviderSettings() {
  const [tab, setTab] = useState<TabId>("video");
  return (
    <section className="settings-card" aria-labelledby="media-provider-title">
      <h3 id="media-provider-title">外部媒体接口</h3>
      <div className="media-provider-tabs" role="tablist" aria-label="外部媒体类型">
        {TABS.map(item => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`media-provider-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`media-provider-panel-${item.id}`}
            className={tab === item.id ? "is-active" : undefined}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`media-provider-panel-${tab}`} aria-labelledby={`media-provider-tab-${tab}`}>
        {tab === "video" ? <VideoTab /> : null}
        {tab === "audio" ? <SyncTab modality="audio" /> : null}
        {tab === "image" ? <SyncTab modality="image" /> : null}
      </div>
    </section>
  );
}
