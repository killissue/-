import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { isAbsolutePackUri, isLocalOnlyPackUri } from "../shared/resource-pack";

/** Documented default repository. Rename the GitHub repo by changing this constant or setting FORMA_PACK_REPOSITORY / FORMA_PACK_BASE_URL. */
export const DEFAULT_PACK_REPOSITORY = "killissue/-";
export const DEFAULT_PACK_RELEASE_TAG = "packs-v1";
export const PACK_DISTRIBUTION_FILENAME = "pack-distribution.json";

export const DEFAULT_PACK_ALLOWED_HOSTS = [
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
] as const;

export type PackDistributionSource = "runtime" | "settings" | "env" | "default";

export type PackDistribution = {
  base_url: string;
  default_base_url: string;
  source: PackDistributionSource;
  repository: string;
  release_tag: string;
};

export function packRepository(explicit?: string): string {
  const value = (explicit || process.env["FORMA_PACK_REPOSITORY"] || DEFAULT_PACK_REPOSITORY).trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) throw new Error("资源包仓库名无效");
  return value;
}

export function defaultPackBaseUrl(repository = packRepository(), tag = DEFAULT_PACK_RELEASE_TAG): string {
  return `https://github.com/${repository}/releases/download/${tag}/`;
}

export function normalizePackBaseUrl(uri: string): string {
  let url: URL;
  try { url = new URL(uri); }
  catch { throw new Error("资源包源地址无效"); }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("资源包源地址无效");
  if (url.username || url.password) throw new Error("资源包源地址不能包含凭据");
  const href = url.href.endsWith("/") ? url.href : url.href + "/";
  return href;
}

export function packDistributionPath(dataDir: string): string {
  return resolve(dataDir, PACK_DISTRIBUTION_FILENAME);
}

export async function readPackDistributionOverride(dataDir: string): Promise<string | undefined> {
  try {
    const parsed = JSON.parse(await readFile(packDistributionPath(dataDir), "utf8")) as { base_url?: unknown };
    return typeof parsed.base_url === "string" && parsed.base_url.trim() ? parsed.base_url.trim() : undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export async function writePackDistributionOverride(dataDir: string, baseUrl: string | null): Promise<void> {
  await mkdir(dataDir, { recursive: true });
  if (!baseUrl) {
    await writeFile(packDistributionPath(dataDir), JSON.stringify({ base_url: null }, null, 2) + "\n");
    return;
  }
  await writeFile(packDistributionPath(dataDir), JSON.stringify({ base_url: normalizePackBaseUrl(baseUrl) }, null, 2) + "\n");
}

export async function resolvePackDistribution(options: {
  dataDir?: string;
  runtimeBaseUrl?: string;
} = {}): Promise<PackDistribution> {
  const repository = packRepository();
  const fallback = defaultPackBaseUrl(repository);
  if (options.runtimeBaseUrl?.trim()) {
    return {
      base_url: normalizePackBaseUrl(options.runtimeBaseUrl),
      default_base_url: fallback,
      source: "runtime",
      repository,
      release_tag: DEFAULT_PACK_RELEASE_TAG,
    };
  }
  if (options.dataDir) {
    const stored = await readPackDistributionOverride(options.dataDir);
    if (stored) {
      return {
        base_url: normalizePackBaseUrl(stored),
        default_base_url: fallback,
        source: "settings",
        repository,
        release_tag: DEFAULT_PACK_RELEASE_TAG,
      };
    }
  }
  const env = process.env["FORMA_PACK_BASE_URL"]?.trim();
  if (env) {
    return {
      base_url: normalizePackBaseUrl(env),
      default_base_url: fallback,
      source: "env",
      repository,
      release_tag: DEFAULT_PACK_RELEASE_TAG,
    };
  }
  return {
    base_url: fallback,
    default_base_url: fallback,
    source: "default",
    repository,
    release_tag: DEFAULT_PACK_RELEASE_TAG,
  };
}

export function resolvePackDownloadUrl(uri: string, baseUrl: string): string {
  if (isLocalOnlyPackUri(uri)) throw new Error("该资源包仅支持本地导入");
  if (isAbsolutePackUri(uri)) return uri;
  if (uri.startsWith("/") || uri.includes("\\") || uri.split("/").some(part => !part || part === "." || part === ".."))
    throw new Error("资源包相对路径无效");
  return new URL(uri, normalizePackBaseUrl(baseUrl)).href;
}

export function packBaseHost(baseUrl: string): string | undefined {
  try { return new URL(normalizePackBaseUrl(baseUrl)).hostname; }
  catch { return undefined; }
}
