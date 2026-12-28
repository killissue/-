import { existsSync } from "node:fs";
import { DEFAULT_VIDEO_PROVIDER, type MediaProviderCapability } from "../shared/media-providers";
import {
  MEDIA_PROVIDER_PRESET_LIST,
  externalVideoSettingsPatchSchema,
  type ExternalVideoProbeResult,
  type ExternalVideoSettingsView,
  type MediaProviderPresetMeta,
} from "../shared/media-provider";
import { readStoredVideoSecrets, writeVideoSecrets } from "./media-secrets";
import {
  mediaProviderConfigPath,
  readExternalVideoSettingsView,
  resolveProviderCredentials,
  saveExternalVideoSettings,
} from "./media-provider-config";
import { assertExternalVideoResolved, assertExternalVideoUrl } from "./media-ssrf";
import { getMediaRuntimeStats, probeExternalVideoProvider } from "./media-async-jobs";

export type VideoProviderStatus = {
  configured: boolean;
  api_key_set: boolean;
  base_url_set: boolean;
  base_url_host: string | null;
  source: "env" | "file" | "mixed" | "unset";
  provider: MediaProviderCapability;
} & ExternalVideoSettingsView & {
  masked_api_key: string | null;
  presets: Pick<MediaProviderPresetMeta, "id" | "name" | "description" | "default_base_url" | "default_model" | "supported_modes">[];
};

const PRESET_CATALOG = MEDIA_PROVIDER_PRESET_LIST.map((p) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  default_base_url: p.default_base_url,
  default_model: p.default_model,
  supported_modes: [...p.supported_modes],
}));

function sourceOf(creds: ReturnType<typeof resolveProviderCredentials>): VideoProviderStatus["source"] {
  if (!creds.api_key && !creds.base_url) return "unset";
  const keyEnv = creds.api_key_source === "env";
  const urlEnv = creds.base_url_source === "env";
  const keyFile = creds.api_key_source === "secrets-file";
  const urlFile = creds.base_url_source === "config" || creds.base_url_source === "secrets-file";
  if ((keyEnv || !creds.api_key) && (urlEnv || !creds.base_url) && (keyEnv || urlEnv)) return "env";
  if ((keyFile || !creds.api_key) && (urlFile || !creds.base_url) && (keyFile || urlFile)) return "file";
  return "mixed";
}

/**
 * Unified redacted view used by GET /api/video-provider and the getExternalVideoSettings action.
 * Never contains the plaintext API key.
 */
export function videoProviderStatus(dataDir: string, env: NodeJS.ProcessEnv = process.env): VideoProviderStatus {
  const creds = resolveProviderCredentials(dataDir, env);
  const view = readExternalVideoSettingsView(dataDir, getMediaRuntimeStats(dataDir), env);
  let host: string | null = null;
  if (creds.base_url) {
    try { host = assertExternalVideoUrl(creds.base_url).hostname; }
    catch { host = null; }
  }
  return {
    ...view,
    configured: Boolean(creds.api_key && creds.base_url),
    api_key_set: Boolean(creds.api_key),
    base_url_set: Boolean(creds.base_url),
    base_url_host: host,
    source: sourceOf(creds),
    provider: DEFAULT_VIDEO_PROVIDER,
    masked_api_key: view.api_key_masked,
    presets: PRESET_CATALOG,
  };
}

export type VideoProviderSaveInput = {
  api_key?: string;
  base_url?: string;
  enabled?: boolean;
  preset?: string;
  model?: string;
  daily_budget_usd?: number;
  estimated_cost_per_clip_usd?: number;
  max_concurrency?: number;
  default_mode?: string;
  timeout_sec?: number;
  prefer_route_auto?: boolean;
  clear_api_key?: boolean;
};

const STAGE_B_FIELDS = [
  "enabled", "preset", "model", "daily_budget_usd", "estimated_cost_per_clip_usd",
  "max_concurrency", "default_mode", "timeout_sec", "prefer_route_auto", "clear_api_key",
] as const;

/**
 * Saves settings from POST /api/video-provider.
 * Legacy Stage 3B bodies ({ api_key, base_url }) keep their old meaning: they only store credentials
 * and never flip the Stage B enabled/preset switches unless Stage B fields are present.
 */
export function saveVideoProviderSecrets(dataDir: string, input: VideoProviderSaveInput) {
  const hasStageBField = STAGE_B_FIELDS.some((field) => input[field] !== undefined);
  const apiKey = typeof input.api_key === "string" && input.api_key.trim() ? input.api_key.trim() : undefined;
  const baseUrl = typeof input.base_url === "string" && input.base_url.trim() ? input.base_url.trim() : undefined;
  if (!hasStageBField) {
    if (baseUrl) assertExternalVideoUrl(baseUrl);
    const current = readStoredVideoSecrets(dataDir);
    if (apiKey || baseUrl) {
      writeVideoSecrets(dataDir, {
        api_key: apiKey ?? current.api_key,
        base_url: baseUrl ?? current.base_url,
      });
    }
    // A Stage B config file owns base_url; keep it aligned so both paths resolve the same endpoint.
    if (baseUrl && existsSync(mediaProviderConfigPath(dataDir))) {
      saveExternalVideoSettings(dataDir, { base_url: baseUrl });
    }
    return videoProviderStatus(dataDir);
  }
  const patch: Record<string, unknown> = {};
  for (const field of STAGE_B_FIELDS) if (input[field] !== undefined) patch[field] = input[field];
  if (apiKey) patch["api_key"] = apiKey;
  if (baseUrl) patch["base_url"] = baseUrl;
  saveExternalVideoSettings(dataDir, externalVideoSettingsPatchSchema.parse(patch));
  return videoProviderStatus(dataDir);
}

export async function testVideoProvider(dataDir: string, env: NodeJS.ProcessEnv = process.env) {
  const status = videoProviderStatus(dataDir, env);
  if (!status.configured) return { ok: false as const, status, error: "尚未配置外部视频模型" };
  const creds = resolveProviderCredentials(dataDir, env);
  try {
    await assertExternalVideoResolved(creds.base_url);
    return { ok: true as const, status, error: null };
  } catch (error) {
    return { ok: false as const, status, error: error instanceof Error ? error.message : "外部视频地址无法解析" };
  }
}

/** Real connectivity probe (SSRF + DNS checked, redirects re-validated). Does not start billable generation. */
export async function probeVideoProvider(dataDir: string, env: NodeJS.ProcessEnv = process.env): Promise<{
  ok: boolean;
  status: VideoProviderStatus;
  error: string | null;
  probe: ExternalVideoProbeResult;
}> {
  const creds = resolveProviderCredentials(dataDir, env);
  let dnsError: string | null = null;
  if (creds.base_url) {
    try { await assertExternalVideoResolved(creds.base_url); }
    catch (error) { dnsError = error instanceof Error ? error.message : "外部视频地址无法解析"; }
  }
  const probe = dnsError
    ? { ok: false, status: "degraded" as const, latency_ms: 0, detail: dnsError }
    : await probeExternalVideoProvider(dataDir, { env });
  return { ok: probe.ok, status: videoProviderStatus(dataDir, env), error: probe.ok ? null : probe.detail, probe };
}
