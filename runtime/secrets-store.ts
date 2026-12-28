import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import type { ApiKeySource } from "../shared/media-provider";

export const SECRETS_FILE_NAME = "secrets.json";
export const SECRETS_FORMAT = "forma-secrets@1";

interface SecretsEnvelope {
  format: typeof SECRETS_FORMAT;
  updated_at: string;
  secrets: Record<string, string>;
}

export interface ResolvedSecret {
  value: string | null;
  source: ApiKeySource;
  env_key?: string;
}

export function secretsFilePath(dataDir: string): string {
  return resolve(dataDir, SECRETS_FILE_NAME);
}

function readSecretsEnvelope(dataDir: string): SecretsEnvelope {
  const file = secretsFilePath(dataDir);
  if (!existsSync(file)) {
    return { format: SECRETS_FORMAT, updated_at: "", secrets: {} };
  }
  // Same rule as the remote Stage 3A secrets file: refuse group/other-readable secret files.
  if (process.platform !== "win32" && (statSync(file).mode & 0o077)) {
    throw new Error("外部视频密钥文件权限必须是 0o600");
  }
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<SecretsEnvelope>;
    const secrets: Record<string, string> = {};
    if (raw && typeof raw.secrets === "object" && raw.secrets !== null) {
      for (const [k, v] of Object.entries(raw.secrets)) {
        if (typeof v === "string" && v.trim()) {
          secrets[k] = v.trim();
        }
      }
    }
    return {
      format: SECRETS_FORMAT,
      updated_at: typeof raw.updated_at === "string" ? raw.updated_at : "",
      secrets,
    };
  } catch {
    return { format: SECRETS_FORMAT, updated_at: "", secrets: {} };
  }
}

function writeSecretsEnvelope(dataDir: string, envelope: SecretsEnvelope): void {
  const dir = resolve(dataDir);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const file = secretsFilePath(dir);
  const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const payload = JSON.stringify({ ...envelope, updated_at: new Date().toISOString() }, null, 2) + "\n";
  writeFileSync(tmp, payload, { encoding: "utf8", mode: 0o600 });
  try {
    chmodSync(tmp, 0o600);
  } catch {
    // Best-effort on non-POSIX filesystems.
  }
  renameSync(tmp, file);
  try {
    chmodSync(file, 0o600);
  } catch {
    // Best-effort on non-POSIX filesystems.
  }
}

export function resolveSecret(
  dataDir: string,
  keyName: string,
  envKeys: readonly string[] = [],
  env: Record<string, string | undefined> = process.env,
): ResolvedSecret {
  for (const envKey of envKeys) {
    const value = env[envKey]?.trim();
    if (value) {
      return { value, source: "env", env_key: envKey };
    }
  }
  const envelope = readSecretsEnvelope(dataDir);
  const stored = envelope.secrets[keyName]?.trim();
  if (stored) {
    return { value: stored, source: "secrets-file" };
  }
  return { value: null, source: "none" };
}

export function writeSecret(dataDir: string, keyName: string, value: string): void {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("密钥不能为空；如需清除请使用 clear_api_key");
  }
  const envelope = readSecretsEnvelope(dataDir);
  envelope.secrets[keyName] = trimmed;
  writeSecretsEnvelope(dataDir, envelope);
}

export function deleteSecret(dataDir: string, keyName: string): boolean {
  const file = secretsFilePath(dataDir);
  if (!existsSync(file)) return false;
  const envelope = readSecretsEnvelope(dataDir);
  if (!(keyName in envelope.secrets)) return false;
  delete envelope.secrets[keyName];
  writeSecretsEnvelope(dataDir, envelope);
  return true;
}
