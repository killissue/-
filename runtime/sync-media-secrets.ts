import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export type SyncMediaSecrets = {
  api_key?: string;
  base_url?: string;
};

export const AUDIO_SECRETS_FILENAME = "audio-provider.secrets";
export const IMAGE_SECRETS_FILENAME = "image-provider.secrets";

function secretsPath(dataDir: string, filename: string) {
  return resolve(dataDir, filename);
}

export function writeSyncMediaSecrets(dataDir: string, filename: string, secrets: SyncMediaSecrets) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const path = secretsPath(dataDir, filename);
  writeFileSync(path, JSON.stringify(secrets), { encoding: "utf8", mode: 0o600 });
  try { chmodSync(path, 0o600); } catch { /* Windows and some mounts ignore mode bits. */ }
  return path;
}

export function readStoredSyncMediaSecrets(dataDir: string, filename: string, label: string): SyncMediaSecrets {
  const path = secretsPath(dataDir, filename);
  if (!existsSync(path)) return {};
  const mode = statSync(path).mode & 0o777;
  if (mode & 0o077) throw new Error(`${label}密钥文件权限必须是 0o600`);
  const stored = JSON.parse(readFileSync(path, "utf8")) as SyncMediaSecrets;
  return {
    ...(typeof stored.api_key === "string" && stored.api_key.trim() ? { api_key: stored.api_key.trim() } : {}),
    ...(typeof stored.base_url === "string" && stored.base_url.trim() ? { base_url: stored.base_url.trim() } : {}),
  };
}
