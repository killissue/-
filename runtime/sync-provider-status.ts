import {
  AUDIO_PROVIDER_PRESET_LIST,
  IMAGE_PROVIDER_PRESET_LIST,
  externalAudioSettingsPatchSchema,
  externalImageSettingsPatchSchema,
  type ExternalAudioSettingsView,
  type ExternalImageSettingsView,
  type ExternalSyncProbeResult,
  type SyncMediaPresetMeta,
} from "../shared/media-provider";
import {
  saveExternalAudioSettings,
  saveExternalImageSettings,
} from "./sync-media-config";
import {
  getSyncMediaRuntimeStats,
  probeExternalAudioProvider,
  probeExternalImageProvider,
  readAudioSettingsViewWithStats,
  readImageSettingsViewWithStats,
} from "./media-generate";
import { assertExternalVideoResolved, assertExternalVideoUrl } from "./media-ssrf";

type PresetCatalog = Pick<SyncMediaPresetMeta, "id" | "name" | "description" | "default_base_url" | "default_model">[];

const AUDIO_PRESET_CATALOG: PresetCatalog = AUDIO_PROVIDER_PRESET_LIST.map((p) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  default_base_url: p.default_base_url,
  default_model: p.default_model,
}));

const IMAGE_PRESET_CATALOG: PresetCatalog = IMAGE_PROVIDER_PRESET_LIST.map((p) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  default_base_url: p.default_base_url,
  default_model: p.default_model,
}));

function hostOf(baseUrl: string): string | null {
  if (!baseUrl) return null;
  try { return assertExternalVideoUrl(baseUrl).hostname; }
  catch { return null; }
}

export type SyncProviderStatus<TView> = TView & {
  configured: boolean;
  api_key_set: boolean;
  base_url_set: boolean;
  base_url_host: string | null;
  masked_api_key: string | null;
  presets: PresetCatalog;
};

export function audioProviderStatus(dataDir: string, env: NodeJS.ProcessEnv = process.env): SyncProviderStatus<ExternalAudioSettingsView> {
  const view = readAudioSettingsViewWithStats(dataDir, env);
  return {
    ...view,
    configured: Boolean(view.has_api_key && view.base_url),
    api_key_set: view.has_api_key,
    base_url_set: Boolean(view.base_url),
    base_url_host: hostOf(view.base_url),
    masked_api_key: view.api_key_masked,
    presets: AUDIO_PRESET_CATALOG,
  };
}

export function imageProviderStatus(dataDir: string, env: NodeJS.ProcessEnv = process.env): SyncProviderStatus<ExternalImageSettingsView> {
  const view = readImageSettingsViewWithStats(dataDir, env);
  return {
    ...view,
    configured: Boolean(view.has_api_key && view.base_url),
    api_key_set: view.has_api_key,
    base_url_set: Boolean(view.base_url),
    base_url_host: hostOf(view.base_url),
    masked_api_key: view.api_key_masked,
    presets: IMAGE_PRESET_CATALOG,
  };
}

export type SyncProviderSaveInput = {
  api_key?: string;
  base_url?: string;
  enabled?: boolean;
  preset?: string;
  model?: string;
  voice?: string;
  size?: string;
  quality?: string;
  response_format?: string;
  speed?: number;
  timeout_sec?: number;
  max_concurrency?: number;
  daily_request_budget?: number;
  session_request_budget?: number;
  submit_path?: string;
  extra_headers?: Record<string, string>;
  clear_api_key?: boolean;
};

export function saveAudioProviderSecrets(dataDir: string, input: SyncProviderSaveInput) {
  saveExternalAudioSettings(dataDir, externalAudioSettingsPatchSchema.parse(input), getSyncMediaRuntimeStats(dataDir, "audio"));
  return audioProviderStatus(dataDir);
}

export function saveImageProviderSecrets(dataDir: string, input: SyncProviderSaveInput) {
  saveExternalImageSettings(dataDir, externalImageSettingsPatchSchema.parse(input), getSyncMediaRuntimeStats(dataDir, "image"));
  return imageProviderStatus(dataDir);
}

export async function testAudioProvider(dataDir: string, env: NodeJS.ProcessEnv = process.env) {
  const status = audioProviderStatus(dataDir, env);
  if (!status.configured) return { ok: false as const, status, error: "尚未配置外部配音模型" };
  try {
    await assertExternalVideoResolved(status.base_url);
    return { ok: true as const, status, error: null };
  } catch (error) {
    return { ok: false as const, status, error: error instanceof Error ? error.message : "外部配音地址无法解析" };
  }
}

export async function testImageProvider(dataDir: string, env: NodeJS.ProcessEnv = process.env) {
  const status = imageProviderStatus(dataDir, env);
  if (!status.configured) return { ok: false as const, status, error: "尚未配置外部图片模型" };
  try {
    await assertExternalVideoResolved(status.base_url);
    return { ok: true as const, status, error: null };
  } catch (error) {
    return { ok: false as const, status, error: error instanceof Error ? error.message : "外部图片地址无法解析" };
  }
}

export async function probeAudioProvider(dataDir: string, env: NodeJS.ProcessEnv = process.env): Promise<{
  ok: boolean;
  status: SyncProviderStatus<ExternalAudioSettingsView>;
  error: string | null;
  probe: ExternalSyncProbeResult;
}> {
  const probe = await probeExternalAudioProvider(dataDir, { env });
  return { ok: probe.ok, status: audioProviderStatus(dataDir, env), error: probe.ok ? null : probe.detail, probe };
}

export async function probeImageProvider(dataDir: string, env: NodeJS.ProcessEnv = process.env): Promise<{
  ok: boolean;
  status: SyncProviderStatus<ExternalImageSettingsView>;
  error: string | null;
  probe: ExternalSyncProbeResult;
}> {
  const probe = await probeExternalImageProvider(dataDir, { env });
  return { ok: probe.ok, status: imageProviderStatus(dataDir, env), error: probe.ok ? null : probe.detail, probe };
}
