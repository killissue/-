import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import {
  DEFAULT_EXTERNAL_VIDEO_SETTINGS,
  MEDIA_PROVIDER_PRESETS,
  externalVideoSettingsPatchSchema,
  externalVideoSettingsSchema,
  maskApiKey,
  type ExternalVideoSettings,
  type ExternalVideoSettingsPatch,
  type ExternalVideoSettingsView,
  type MediaProviderPresetId,
  type MediaProviderReadiness,
} from "../shared/media-provider";
import { deleteSecret, resolveSecret, writeSecret } from "./secrets-store";
import { readStoredVideoSecrets, writeVideoSecrets } from "./media-secrets";
import { assertExternalVideoUrl } from "./media-ssrf";

export const MEDIA_PROVIDER_CONFIG_FILE = "media-provider.json";
export const EXTERNAL_VIDEO_SECRET_KEY = "external_video_api_key";

/**
 * SSRF guard shared with the remote Stage 3A/3B video path (runtime/media-ssrf.ts):
 * HTTPS only, no credentials, local Stage B host/IP ranges, plus DNS resolution checks at call time.
 */
export function validateExternalProviderUrl(rawUrl: string): URL {
  if (!rawUrl.trim()) throw new Error("外部视频模型地址不能为空");
  return assertExternalVideoUrl(rawUrl);
}

export function mediaProviderConfigPath(dataDir: string): string {
  return resolve(dataDir, MEDIA_PROVIDER_CONFIG_FILE);
}

export interface StoredExternalVideoSettings {
  settings: ExternalVideoSettings;
  /** False when data/media-provider.json does not exist (remote Stage 3B setups only have video-provider.secrets). */
  file_present: boolean;
}

export function readStoredExternalVideoSettings(dataDir: string): StoredExternalVideoSettings {
  const file = mediaProviderConfigPath(dataDir);
  if (!existsSync(file)) {
    return { settings: { ...DEFAULT_EXTERNAL_VIDEO_SETTINGS }, file_present: false };
  }
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    // Strip any accidental api_key field if someone edited the file manually
    if (raw && typeof raw === "object" && "api_key" in raw) {
      delete raw["api_key"];
    }
    const videoRaw = videoSettingsRecord(raw);
    const parsed = externalVideoSettingsSchema.safeParse(videoRaw);
    return { settings: parsed.success ? parsed.data : { ...DEFAULT_EXTERNAL_VIDEO_SETTINGS }, file_present: true };
  } catch {
    return { settings: { ...DEFAULT_EXTERNAL_VIDEO_SETTINGS }, file_present: true };
  }
}

export function readExternalVideoSettings(dataDir: string): ExternalVideoSettings {
  return readStoredExternalVideoSettings(dataDir).settings;
}

export function readMediaProviderConfigRecord(dataDir: string): Record<string, unknown> {
  const file = mediaProviderConfigPath(dataDir);
  if (!existsSync(file)) return {};
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    if ("api_key" in raw) delete raw["api_key"];
    return raw;
  } catch {
    return {};
  }
}

export function videoSettingsRecord(raw: Record<string, unknown>): Record<string, unknown> {
  if (raw["video"] && typeof raw["video"] === "object" && !Array.isArray(raw["video"]) && !("preset" in raw)) {
    return { ...(raw["video"] as Record<string, unknown>) };
  }
  const { audio: _audio, image: _image, video: _video, api_key: _key, ...video } = raw;
  return video;
}

export function writeMediaProviderConfigRecord(dataDir: string, record: Record<string, unknown>): void {
  const dir = resolve(dataDir);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  const file = mediaProviderConfigPath(dir);
  const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const sanitized = { ...record };
  delete sanitized["api_key"];
  writeFileSync(tmp, JSON.stringify(sanitized, null, 2) + "\n", "utf8");
  renameSync(tmp, file);
}

function writeExternalVideoSettings(dataDir: string, settings: ExternalVideoSettings): void {
  const current = readMediaProviderConfigRecord(dataDir);
  const next: Record<string, unknown> = { ...settings };
  if (current["audio"] && typeof current["audio"] === "object") next["audio"] = current["audio"];
  if (current["image"] && typeof current["image"] === "object") next["image"] = current["image"];
  writeMediaProviderConfigRecord(dataDir, next);
}

export type UnifiedKeySource = "env" | "secrets-file" | "none";

export interface ResolvedProviderCredentials {
  api_key: string | null;
  api_key_source: UnifiedKeySource;
  base_url: string;
  base_url_source: "env" | "config" | "secrets-file" | "none";
  settings: ExternalVideoSettings;
  config_file_present: boolean;
}

const REMOTE_KEY_ENV = "FORMA_VIDEO_PROVIDER_API_KEY";
const REMOTE_URL_ENV = "FORMA_VIDEO_PROVIDER_BASE_URL";

function envValue(env: Record<string, string | undefined>, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

/**
 * One credential view for the remote Stage 3A/3B path and the local Stage B presets.
 * API key priority: FORMA_VIDEO_PROVIDER_API_KEY > preset env keys > data/video-provider.secrets > data/secrets.json.
 * Base URL priority: FORMA_VIDEO_PROVIDER_BASE_URL > data/media-provider.json > data/video-provider.secrets.
 * Secret files are refused when group/other readable (0o600 rule).
 */
export function resolveProviderCredentials(
  dataDir: string,
  env: Record<string, string | undefined> = process.env,
): ResolvedProviderCredentials {
  const stored = readStoredExternalVideoSettings(dataDir);
  const remoteFile = readStoredVideoSecrets(dataDir);
  const preset = stored.settings.preset;
  const presetEnvKeys = MEDIA_PROVIDER_PRESETS[preset]?.env_keys ?? [];

  let api_key: string | null = null;
  let api_key_source: UnifiedKeySource = "none";
  const remoteEnvKey = envValue(env, REMOTE_KEY_ENV);
  if (remoteEnvKey) {
    api_key = remoteEnvKey;
    api_key_source = "env";
  } else {
    for (const key of Array.from(new Set([...presetEnvKeys, "FORMA_VIDEO_API_KEY"]))) {
      const value = envValue(env, key);
      if (value) {
        api_key = value;
        api_key_source = "env";
        break;
      }
    }
  }
  if (!api_key && remoteFile.api_key) {
    api_key = remoteFile.api_key;
    api_key_source = "secrets-file";
  }
  if (!api_key) {
    const local = resolveSecret(dataDir, EXTERNAL_VIDEO_SECRET_KEY, [], env);
    if (local.value) {
      api_key = local.value;
      api_key_source = "secrets-file";
    }
  }

  let base_url = "";
  let base_url_source: ResolvedProviderCredentials["base_url_source"] = "none";
  const remoteEnvUrl = envValue(env, REMOTE_URL_ENV);
  if (remoteEnvUrl) {
    base_url = remoteEnvUrl;
    base_url_source = "env";
  } else if (stored.settings.base_url.trim()) {
    base_url = stored.settings.base_url.trim();
    base_url_source = "config";
  } else if (remoteFile.base_url) {
    base_url = remoteFile.base_url;
    base_url_source = "secrets-file";
  }

  // Remote Stage 3B configuration without a Stage B config file counts as an enabled custom endpoint.
  let settings: ExternalVideoSettings = { ...stored.settings, base_url };
  if (!stored.file_present && api_key && base_url) {
    settings = { ...settings, enabled: true, preset: "custom-http" };
  }
  return { api_key, api_key_source, base_url, base_url_source, settings, config_file_present: stored.file_present };
}

export function resolveExternalVideoApiKey(
  dataDir: string,
  _preset: MediaProviderPresetId,
  env: Record<string, string | undefined> = process.env,
): { value: string | null; source: UnifiedKeySource } {
  const resolved = resolveProviderCredentials(dataDir, env);
  return { value: resolved.api_key, source: resolved.api_key_source };
}

export function computeProviderReadiness(
  settings: ExternalVideoSettings,
  hasApiKey: boolean,
): { readiness: MediaProviderReadiness; detail: string } {
  if (!settings.enabled || settings.preset === "disabled") {
    if (settings.preset === "disabled" && !hasApiKey && !settings.base_url.trim()) {
      return {
        readiness: "unconfigured",
        detail: "尚未配置外部视频模型（可在设置页接入）",
      };
    }
    return {
      readiness: "disabled",
      detail: "外部视频模型已禁用（可在设置页重新开启）",
    };
  }
  if (!hasApiKey) {
    const meta = MEDIA_PROVIDER_PRESETS[settings.preset];
    return {
      readiness: "unconfigured",
      detail: `已选择 ${meta.name}，但尚未配置 API Key`,
    };
  }
  try {
    validateExternalProviderUrl(settings.base_url);
  } catch (err) {
    return {
      readiness: "degraded",
      detail: err instanceof Error ? err.message : "外部视频模型端点配置无效",
    };
  }
  if (!settings.model.trim()) {
    if (settings.preset === "custom-http") {
      return {
        readiness: "ready",
        detail: `外部视频模型已就绪（${MEDIA_PROVIDER_PRESETS["custom-http"].name}${settings.base_url ? "" : ""}）`,
      };
    }
    return {
      readiness: "degraded",
      detail: "已启用外部视频模型，但未填写模型名称",
    };
  }
  const meta = MEDIA_PROVIDER_PRESETS[settings.preset];
  return {
    readiness: "ready",
    detail: `外部视频模型已就绪（${meta.name} · ${settings.model.trim()}）`,
  };
}

export function readExternalVideoSettingsView(
  dataDir: string,
  runtimeStats: { daily_spend_usd?: number; active_jobs?: number } = {},
  env: Record<string, string | undefined> = process.env,
): ExternalVideoSettingsView {
  const creds = resolveProviderCredentials(dataDir, env);
  const hasApiKey = Boolean(creds.api_key);
  const { readiness, detail } = computeProviderReadiness(creds.settings, hasApiKey);
  return {
    ...creds.settings,
    has_api_key: hasApiKey,
    api_key_source: creds.api_key_source,
    api_key_masked: maskApiKey(creds.api_key),
    daily_spend_usd: Number((runtimeStats.daily_spend_usd ?? 0).toFixed(4)),
    active_jobs: runtimeStats.active_jobs ?? 0,
    readiness,
    readiness_detail: detail,
  };
}

export function saveExternalVideoSettings(
  dataDir: string,
  rawPatch: ExternalVideoSettingsPatch,
  runtimeStats: { daily_spend_usd?: number; active_jobs?: number } = {},
  env: Record<string, string | undefined> = process.env,
): ExternalVideoSettingsView {
  const patch = externalVideoSettingsPatchSchema.parse(rawPatch);
  const stored = readStoredExternalVideoSettings(dataDir);
  const creds = resolveProviderCredentials(dataDir, {});
  // Start from the effective view so a remote-only Stage 3B setup keeps its base URL.
  const current: ExternalVideoSettings = stored.file_present
    ? { ...stored.settings, base_url: stored.settings.base_url.trim() || creds.base_url }
    : { ...creds.settings };
  const nextPreset = patch.preset ?? current.preset;
  const presetMeta = MEDIA_PROVIDER_PRESETS[nextPreset];

  let nextBaseUrl = patch.base_url !== undefined ? patch.base_url.trim() : current.base_url;
  let nextModel = patch.model !== undefined ? patch.model.trim() : current.model;

  if (patch.preset && patch.preset !== current.preset && patch.preset !== "disabled") {
    if (patch.base_url === undefined && presetMeta.default_base_url) {
      nextBaseUrl = presetMeta.default_base_url;
    }
    if (patch.model === undefined && presetMeta.default_model) {
      nextModel = presetMeta.default_model;
    }
  }

  const nextEnabled =
    nextPreset === "disabled" ? false : (patch.enabled ?? current.enabled);

  if (nextBaseUrl) {
    validateExternalProviderUrl(nextBaseUrl);
  } else if (nextEnabled) {
    throw new Error("启用外部视频模型时必须填写有效的 https:// 接口地址");
  }

  const next: ExternalVideoSettings = externalVideoSettingsSchema.parse({
    ...current,
    ...patch,
    preset: nextPreset,
    enabled: nextEnabled,
    base_url: nextBaseUrl,
    model: nextModel,
  });

  if (patch.clear_api_key) {
    deleteSecret(dataDir, EXTERNAL_VIDEO_SECRET_KEY);
    const remote = readStoredVideoSecrets(dataDir);
    if (remote.api_key) {
      const { api_key: _drop, ...rest } = remote;
      writeVideoSecrets(dataDir, rest);
    }
  } else if (typeof patch.api_key === "string" && patch.api_key.trim().length > 0) {
    const key = patch.api_key.trim();
    writeSecret(dataDir, EXTERNAL_VIDEO_SECRET_KEY, key);
    const remote = readStoredVideoSecrets(dataDir);
    writeVideoSecrets(dataDir, { ...remote, api_key: key });
  }

  // Keep the remote Stage 3A file's base_url aligned so POST /api/media-jobs uses the same endpoint.
  if (nextBaseUrl) {
    const remote = readStoredVideoSecrets(dataDir);
    if (remote.base_url !== nextBaseUrl) writeVideoSecrets(dataDir, { ...remote, base_url: nextBaseUrl });
  }

  writeExternalVideoSettings(dataDir, next);
  return readExternalVideoSettingsView(dataDir, runtimeStats, env);
}
