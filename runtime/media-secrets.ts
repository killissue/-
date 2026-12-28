import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export const VIDEO_SECRETS_FILENAME = "video-provider.secrets";

export type VideoProviderSecrets = {
  api_key?: string;
  base_url?: string;
};

export function videoSecretsPath(dataDir: string) {
  return resolve(dataDir, VIDEO_SECRETS_FILENAME);
}

export function redactSecrets(text: string, secrets: string[] = []) {
  let out = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 4) out = out.split(secret).join("[redacted]");
  }
  return out
    .replace(/(authorization\s*[:=]\s*bearer\s+)[^\s"']+/gi, "$1[redacted]")
    .replace(/(api[_-]?key\s*[:=]\s*)[^\s"']+/gi, "$1[redacted]");
}

export function writeVideoSecrets(dataDir: string, secrets: VideoProviderSecrets) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const path = videoSecretsPath(dataDir);
  writeFileSync(path, JSON.stringify(secrets), { encoding: "utf8", mode: 0o600 });
  try { chmodSync(path, 0o600); } catch { /* Windows and some mounts ignore mode bits. */ }
  return path;
}

export function readVideoSecrets(dataDir: string, env: NodeJS.ProcessEnv = process.env): VideoProviderSecrets {
  const fromEnv: VideoProviderSecrets = {
    ...(env["FORMA_VIDEO_PROVIDER_API_KEY"] ? { api_key: env["FORMA_VIDEO_PROVIDER_API_KEY"] } : {}),
    ...(env["FORMA_VIDEO_PROVIDER_BASE_URL"] ? { base_url: env["FORMA_VIDEO_PROVIDER_BASE_URL"] } : {}),
  };
  const path = videoSecretsPath(dataDir);
  if (!existsSync(path)) return fromEnv;
  const mode = statSync(path).mode & 0o777;
  if (mode & 0o077) throw new Error("视频提供方密钥文件权限必须是 0o600");
  const stored = JSON.parse(readFileSync(path, "utf8")) as VideoProviderSecrets;
  return {
    api_key: fromEnv.api_key ?? stored.api_key,
    base_url: fromEnv.base_url ?? stored.base_url,
  };
}

/**
 * Stored (file-only) secrets from the remote Stage 3A file, with the same 0o600 read check.
 * Environment overrides are applied by the unified resolver in media-provider-config.
 */
export function readStoredVideoSecrets(dataDir: string): VideoProviderSecrets {
  const path = videoSecretsPath(dataDir);
  if (!existsSync(path)) return {};
  const mode = statSync(path).mode & 0o777;
  if (mode & 0o077) throw new Error("视频提供方密钥文件权限必须是 0o600");
  const stored = JSON.parse(readFileSync(path, "utf8")) as VideoProviderSecrets;
  return {
    ...(typeof stored.api_key === "string" && stored.api_key.trim() ? { api_key: stored.api_key.trim() } : {}),
    ...(typeof stored.base_url === "string" && stored.base_url.trim() ? { base_url: stored.base_url.trim() } : {}),
  };
}
