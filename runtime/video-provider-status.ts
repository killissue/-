import { DEFAULT_VIDEO_PROVIDER, type MediaProviderCapability } from "../shared/media-providers";
import { readVideoSecrets, writeVideoSecrets, type VideoProviderSecrets } from "./media-secrets";
import { assertExternalVideoResolved, assertExternalVideoUrl } from "./media-ssrf";

export type VideoProviderStatus = {
  configured: boolean;
  api_key_set: boolean;
  base_url_set: boolean;
  base_url_host: string | null;
  source: "env" | "file" | "mixed" | "unset";
  provider: MediaProviderCapability;
};

function sourceOf(dataDir: string, env: NodeJS.ProcessEnv): VideoProviderStatus["source"] {
  const secrets = readVideoSecrets(dataDir, env);
  const envKey = Boolean(env["FORMA_VIDEO_PROVIDER_API_KEY"]);
  const envUrl = Boolean(env["FORMA_VIDEO_PROVIDER_BASE_URL"]);
  if (!secrets.api_key && !secrets.base_url) return "unset";
  if (envKey && envUrl) return "env";
  if (envKey || envUrl) return "mixed";
  return "file";
}

export function videoProviderStatus(dataDir: string, env: NodeJS.ProcessEnv = process.env): VideoProviderStatus {
  const secrets = readVideoSecrets(dataDir, env);
  let host: string | null = null;
  if (secrets.base_url) {
    try { host = assertExternalVideoUrl(secrets.base_url).hostname; }
    catch { host = null; }
  }
  return {
    configured: Boolean(secrets.api_key && secrets.base_url),
    api_key_set: Boolean(secrets.api_key),
    base_url_set: Boolean(secrets.base_url),
    base_url_host: host,
    source: sourceOf(dataDir, env),
    provider: DEFAULT_VIDEO_PROVIDER,
  };
}

export function saveVideoProviderSecrets(dataDir: string, input: { api_key?: string; base_url?: string }) {
  const current = readVideoSecrets(dataDir, {});
  const next: VideoProviderSecrets = {
    api_key: input.api_key?.trim() ? input.api_key.trim() : current.api_key,
    base_url: input.base_url?.trim() ? input.base_url.trim() : current.base_url,
  };
  if (next.base_url) assertExternalVideoUrl(next.base_url);
  writeVideoSecrets(dataDir, next);
  return videoProviderStatus(dataDir, {});
}

export async function testVideoProvider(dataDir: string, env: NodeJS.ProcessEnv = process.env) {
  const status = videoProviderStatus(dataDir, env);
  if (!status.configured) return { ok: false as const, status, error: "尚未配置外部视频模型" };
  const secrets = readVideoSecrets(dataDir, env);
  try {
    await assertExternalVideoResolved(secrets.base_url!);
    return { ok: true as const, status, error: null };
  } catch (error) {
    return { ok: false as const, status, error: error instanceof Error ? error.message : "外部视频地址无法解析" };
  }
}
