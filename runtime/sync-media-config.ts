import {
  AUDIO_PROVIDER_PRESETS,
  DEFAULT_EXTERNAL_AUDIO_SETTINGS,
  DEFAULT_EXTERNAL_IMAGE_SETTINGS,
  IMAGE_PROVIDER_PRESETS,
  externalAudioSettingsPatchSchema,
  externalAudioSettingsSchema,
  externalImageSettingsPatchSchema,
  externalImageSettingsSchema,
  maskApiKey,
  type ExternalAudioSettings,
  type ExternalAudioSettingsPatch,
  type ExternalAudioSettingsView,
  type ExternalImageSettings,
  type ExternalImageSettingsPatch,
  type ExternalImageSettingsView,
  type MediaProviderReadiness,
  type SyncMediaPresetId,
  type SyncMediaPresetMeta,
} from "../shared/media-provider";
import { deleteSecret, resolveSecret, writeSecret } from "./secrets-store";
import { validateExternalProviderUrl, readMediaProviderConfigRecord, writeMediaProviderConfigRecord, videoSettingsRecord } from "./media-provider-config";
import {
  AUDIO_SECRETS_FILENAME,
  IMAGE_SECRETS_FILENAME,
  readStoredSyncMediaSecrets,
  writeSyncMediaSecrets,
} from "./sync-media-secrets";

export const EXTERNAL_AUDIO_SECRET_KEY = "external_audio_api_key";
export const EXTERNAL_IMAGE_SECRET_KEY = "external_image_api_key";

export type SyncModality = "audio" | "image";

export interface ResolvedSyncCredentials<TSettings> {
  api_key: string | null;
  api_key_source: "env" | "secrets-file" | "none";
  base_url: string;
  settings: TSettings;
}

function envValue(env: Record<string, string | undefined>, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

function stripSecretFields(raw: Record<string, unknown>): Record<string, unknown> {
  const next = { ...raw };
  delete next["api_key"];
  return next;
}

function readNestedSettings<T>(
  dataDir: string,
  key: SyncModality,
  schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } },
  fallback: T,
): T {
  const raw = readMediaProviderConfigRecord(dataDir);
  const nested = raw[key];
  if (!nested || typeof nested !== "object" || Array.isArray(nested)) return { ...fallback };
  const parsed = schema.safeParse(stripSecretFields(nested as Record<string, unknown>));
  return parsed.success ? parsed.data : { ...fallback };
}

function writeNestedSettings(dataDir: string, key: SyncModality, settings: unknown): void {
  const current = readMediaProviderConfigRecord(dataDir);
  const video = Object.keys(videoSettingsRecord(current)).length
    ? videoSettingsRecord(current)
    : {};
  const next: Record<string, unknown> = { ...video };
  if (current["audio"] && typeof current["audio"] === "object") next["audio"] = current["audio"];
  if (current["image"] && typeof current["image"] === "object") next["image"] = current["image"];
  next[key] = settings;
  writeMediaProviderConfigRecord(dataDir, next);
}

function resolveSyncCredentials<TSettings extends { preset: SyncMediaPresetId; base_url: string }>(
  dataDir: string,
  settings: TSettings,
  presets: Record<SyncMediaPresetId, SyncMediaPresetMeta>,
  secretKey: string,
  secretsFile: string,
  label: string,
  extraEnvKeys: readonly string[],
  env: Record<string, string | undefined>,
): ResolvedSyncCredentials<TSettings> {
  const storedFile = readStoredSyncMediaSecrets(dataDir, secretsFile, label);
  const presetEnvKeys = presets[settings.preset]?.env_keys ?? [];
  let api_key: string | null = null;
  let api_key_source: ResolvedSyncCredentials<TSettings>["api_key_source"] = "none";
  for (const key of Array.from(new Set([...extraEnvKeys, ...presetEnvKeys]))) {
    const value = envValue(env, key);
    if (value) {
      api_key = value;
      api_key_source = "env";
      break;
    }
  }
  if (!api_key && storedFile.api_key) {
    api_key = storedFile.api_key;
    api_key_source = "secrets-file";
  }
  if (!api_key) {
    const local = resolveSecret(dataDir, secretKey, [], env);
    if (local.value) {
      api_key = local.value;
      api_key_source = "secrets-file";
    }
  }
  const base_url = settings.base_url.trim() || storedFile.base_url || "";
  return { api_key, api_key_source, base_url, settings: { ...settings, base_url } };
}

function computeSyncReadiness(
  settings: { enabled: boolean; preset: SyncMediaPresetId; base_url: string; model: string },
  hasApiKey: boolean,
  presets: Record<SyncMediaPresetId, SyncMediaPresetMeta>,
  noun: string,
): { readiness: MediaProviderReadiness; detail: string } {
  if (!settings.enabled || settings.preset === "disabled") {
    if (settings.preset === "disabled" && !hasApiKey && !settings.base_url.trim()) {
      return { readiness: "unconfigured", detail: `尚未配置外部${noun}（可在设置页接入）` };
    }
    return { readiness: "disabled", detail: `外部${noun}已禁用（可在设置页重新开启）` };
  }
  if (!hasApiKey) {
    return { readiness: "unconfigured", detail: `已选择 ${presets[settings.preset].name}，但尚未配置 API Key` };
  }
  try {
    validateExternalProviderUrl(settings.base_url);
  } catch (err) {
    return { readiness: "degraded", detail: err instanceof Error ? err.message : `外部${noun}端点配置无效` };
  }
  if (!settings.model.trim() && settings.preset !== "custom-http") {
    return { readiness: "degraded", detail: `已启用外部${noun}，但未填写模型名称` };
  }
  const meta = presets[settings.preset];
  const model = settings.model.trim();
  return {
    readiness: "ready",
    detail: model ? `外部${noun}已就绪（${meta.name} · ${model}）` : `外部${noun}已就绪（${meta.name}）`,
  };
}

function applyPresetDefaults<T extends { preset: SyncMediaPresetId; base_url: string; model: string; enabled: boolean }>(
  current: T,
  patch: { preset?: SyncMediaPresetId; base_url?: string; model?: string; enabled?: boolean },
  presets: Record<SyncMediaPresetId, SyncMediaPresetMeta>,
  noun: string,
): { nextPreset: SyncMediaPresetId; nextBaseUrl: string; nextModel: string; nextEnabled: boolean } {
  const nextPreset = patch.preset ?? current.preset;
  const presetMeta = presets[nextPreset];
  let nextBaseUrl = patch.base_url !== undefined ? patch.base_url.trim() : current.base_url;
  let nextModel = patch.model !== undefined ? patch.model.trim() : current.model;
  if (patch.preset && patch.preset !== current.preset && patch.preset !== "disabled") {
    if (patch.base_url === undefined && presetMeta.default_base_url) nextBaseUrl = presetMeta.default_base_url;
    if (patch.model === undefined && presetMeta.default_model) nextModel = presetMeta.default_model;
  }
  const nextEnabled = nextPreset === "disabled" ? false : (patch.enabled ?? current.enabled);
  if (nextBaseUrl) validateExternalProviderUrl(nextBaseUrl);
  else if (nextEnabled) throw new Error(`启用外部${noun}时必须填写有效的 https:// 接口地址`);
  return { nextPreset, nextBaseUrl, nextModel, nextEnabled };
}

function persistSecret(
  dataDir: string,
  secretKey: string,
  secretsFile: string,
  patch: { api_key?: string; clear_api_key?: boolean },
  baseUrl: string,
): void {
  if (patch.clear_api_key) {
    deleteSecret(dataDir, secretKey);
    const remote = readStoredSyncMediaSecrets(dataDir, secretsFile, "");
    if (remote.api_key || remote.base_url) {
      const { api_key: _drop, ...rest } = remote;
      writeSyncMediaSecrets(dataDir, secretsFile, rest);
    }
  } else if (typeof patch.api_key === "string" && patch.api_key.trim()) {
    const key = patch.api_key.trim();
    writeSecret(dataDir, secretKey, key);
    const remote = readStoredSyncMediaSecrets(dataDir, secretsFile, "");
    writeSyncMediaSecrets(dataDir, secretsFile, { ...remote, api_key: key });
  }
  if (baseUrl) {
    const remote = readStoredSyncMediaSecrets(dataDir, secretsFile, "");
    if (remote.base_url !== baseUrl) writeSyncMediaSecrets(dataDir, secretsFile, { ...remote, base_url: baseUrl });
  }
}

export function readExternalAudioSettings(dataDir: string): ExternalAudioSettings {
  return readNestedSettings(dataDir, "audio", externalAudioSettingsSchema, DEFAULT_EXTERNAL_AUDIO_SETTINGS);
}

export function readExternalImageSettings(dataDir: string): ExternalImageSettings {
  return readNestedSettings(dataDir, "image", externalImageSettingsSchema, DEFAULT_EXTERNAL_IMAGE_SETTINGS);
}

export function resolveAudioCredentials(
  dataDir: string,
  env: Record<string, string | undefined> = process.env,
): ResolvedSyncCredentials<ExternalAudioSettings> {
  return resolveSyncCredentials(
    dataDir,
    readExternalAudioSettings(dataDir),
    AUDIO_PROVIDER_PRESETS,
    EXTERNAL_AUDIO_SECRET_KEY,
    AUDIO_SECRETS_FILENAME,
    "配音提供方",
    ["FORMA_TTS_API_KEY", "FORMA_AUDIO_API_KEY", "FORMA_AUDIO_PROVIDER_API_KEY"],
    env,
  );
}

export function resolveImageCredentials(
  dataDir: string,
  env: Record<string, string | undefined> = process.env,
): ResolvedSyncCredentials<ExternalImageSettings> {
  return resolveSyncCredentials(
    dataDir,
    readExternalImageSettings(dataDir),
    IMAGE_PROVIDER_PRESETS,
    EXTERNAL_IMAGE_SECRET_KEY,
    IMAGE_SECRETS_FILENAME,
    "图片提供方",
    ["FORMA_IMAGE_API_KEY", "FORMA_IMAGE_PROVIDER_API_KEY"],
    env,
  );
}

export function readExternalAudioSettingsView(
  dataDir: string,
  runtimeStats: { daily_requests?: number; session_requests?: number; active_jobs?: number } = {},
  env: Record<string, string | undefined> = process.env,
): ExternalAudioSettingsView {
  const creds = resolveAudioCredentials(dataDir, env);
  const hasApiKey = Boolean(creds.api_key);
  const { readiness, detail } = computeSyncReadiness(creds.settings, hasApiKey, AUDIO_PROVIDER_PRESETS, "配音");
  return {
    ...creds.settings,
    has_api_key: hasApiKey,
    api_key_source: creds.api_key_source,
    api_key_masked: maskApiKey(creds.api_key),
    daily_requests: runtimeStats.daily_requests ?? 0,
    session_requests: runtimeStats.session_requests ?? 0,
    active_jobs: runtimeStats.active_jobs ?? 0,
    readiness,
    readiness_detail: detail,
  };
}

export function readExternalImageSettingsView(
  dataDir: string,
  runtimeStats: { daily_requests?: number; session_requests?: number; active_jobs?: number } = {},
  env: Record<string, string | undefined> = process.env,
): ExternalImageSettingsView {
  const creds = resolveImageCredentials(dataDir, env);
  const hasApiKey = Boolean(creds.api_key);
  const { readiness, detail } = computeSyncReadiness(creds.settings, hasApiKey, IMAGE_PROVIDER_PRESETS, "图片");
  return {
    ...creds.settings,
    has_api_key: hasApiKey,
    api_key_source: creds.api_key_source,
    api_key_masked: maskApiKey(creds.api_key),
    daily_requests: runtimeStats.daily_requests ?? 0,
    session_requests: runtimeStats.session_requests ?? 0,
    active_jobs: runtimeStats.active_jobs ?? 0,
    readiness,
    readiness_detail: detail,
  };
}

export function saveExternalAudioSettings(
  dataDir: string,
  rawPatch: ExternalAudioSettingsPatch,
  runtimeStats: { daily_requests?: number; session_requests?: number; active_jobs?: number } = {},
  env: Record<string, string | undefined> = process.env,
): ExternalAudioSettingsView {
  const patch = externalAudioSettingsPatchSchema.parse(rawPatch);
  const current = readExternalAudioSettings(dataDir);
  const { nextPreset, nextBaseUrl, nextModel, nextEnabled } = applyPresetDefaults(current, patch, AUDIO_PROVIDER_PRESETS, "配音");
  const next = externalAudioSettingsSchema.parse({
    ...current,
    ...patch,
    preset: nextPreset,
    enabled: nextEnabled,
    base_url: nextBaseUrl,
    model: nextModel,
  });
  persistSecret(dataDir, EXTERNAL_AUDIO_SECRET_KEY, AUDIO_SECRETS_FILENAME, patch, nextBaseUrl);
  const { extra_headers, ...stored } = next;
  writeNestedSettings(dataDir, "audio", extra_headers ? { ...stored, extra_headers } : stored);
  return readExternalAudioSettingsView(dataDir, runtimeStats, env);
}

export function saveExternalImageSettings(
  dataDir: string,
  rawPatch: ExternalImageSettingsPatch,
  runtimeStats: { daily_requests?: number; session_requests?: number; active_jobs?: number } = {},
  env: Record<string, string | undefined> = process.env,
): ExternalImageSettingsView {
  const patch = externalImageSettingsPatchSchema.parse(rawPatch);
  const current = readExternalImageSettings(dataDir);
  const { nextPreset, nextBaseUrl, nextModel, nextEnabled } = applyPresetDefaults(current, patch, IMAGE_PROVIDER_PRESETS, "图片");
  const next = externalImageSettingsSchema.parse({
    ...current,
    ...patch,
    preset: nextPreset,
    enabled: nextEnabled,
    base_url: nextBaseUrl,
    model: nextModel,
  });
  persistSecret(dataDir, EXTERNAL_IMAGE_SECRET_KEY, IMAGE_SECRETS_FILENAME, patch, nextBaseUrl);
  const { extra_headers, ...stored } = next;
  writeNestedSettings(dataDir, "image", extra_headers ? { ...stored, extra_headers } : stored);
  return readExternalImageSettingsView(dataDir, runtimeStats, env);
}
