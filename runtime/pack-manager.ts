import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Uint8ArrayReader, ZipReader, type FileEntry } from "@zip.js/zip.js";
import {
  isLocalOnlyPackUri, missingPackInfo, packCacheKey, packCatalogSchema, packManifestSchema,
  type MissingPack, type PackCatalog, type PackManifest, type PackState,
} from "../shared/resource-pack";
import { parsePackRef } from "../shared/design-resources.mjs";
import { fetchPackArchive, defaultAllowedPackHosts, type PackLookup } from "./pack-download";
import { resolvePackDistribution, resolvePackDownloadUrl } from "./pack-distribution";

export { assertPackDownloadUrl } from "./pack-download";

export const PACK_FILE_LIMIT = 256;
export const PACK_TOTAL_BYTES_LIMIT = 64 * 1024 * 1024;
export const PACK_ALLOWED_EXTENSIONS = new Set([
  ".glb", ".gltf", ".vrm", ".bin",
  ".png", ".jpg", ".jpeg", ".webp", ".hdr", ".ktx2",
  ".mp3", ".wav", ".ogg", ".m4a", ".flac", ".opus",
  ".json", ".txt", ".md",
]);
const BLOCKED_EXTENSIONS = new Set([
  ".exe", ".dll", ".so", ".dylib", ".bat", ".cmd", ".com", ".msi", ".scr",
  ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".wasm", ".sh", ".ps1",
  ".html", ".htm", ".svg", ".xhtml",
]);

export type PackManagerOptions = {
  dataDir: string;
  catalogPath: string;
  allowLocalHttp?: boolean;
  allowedHosts?: string[];
  fetchImpl?: (input: string | URL, init?: RequestInit) => Promise<Response>;
  lookupImpl?: PackLookup;
  baseUrl?: string;
  fileLimit?: number;
  totalBytesLimit?: number;
};

export type PackStatus = {
  pack_id: string;
  version: string;
  kind: PackManifest["kind"];
  bytes: number;
  sha256: string;
  state: PackState;
  cache_key: string;
  files: { path: string; bytes: number; sha256: string }[];
  missing_pack?: MissingPack;
  received_bytes?: number;
};

export type ResolvedAsset = {
  ref: string;
  state: PackState | "local";
  path?: string;
  url?: string;
  missing_pack?: MissingPack;
};

type Stamp = { pack_id: string; version: string; sha256: string; bytes: number; files: PackManifest["files"] };

function inside(root: string, file: string) {
  const rel = relative(root, file);
  return rel !== "" && rel !== ".." && !isAbsolute(rel) && !rel.startsWith(".." + sep);
}

export function resolvePackDataDir(explicit?: string, fallback = resolve("data")): string {
  return resolve(explicit || process.env["FORMA_DATA_DIR"] || process.env["DIRECTOR_DATA_DIR"] || fallback);
}

export function packsRoot(dataDir: string): string {
  return resolve(dataDir, "packs");
}

function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function hashFile(path: string): Promise<{ bytes: number; sha256: string }> {
  const data = await readFile(path);
  return { bytes: data.byteLength, sha256: sha256(data) };
}

function extensionOf(path: string): string {
  return extname(path).toLowerCase();
}

export function assertSafePackPath(entryPath: string): string {
  const normalized = entryPath.replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized) || normalized.includes("\0"))
    throw new Error("资源包路径无效");
  const parts = normalized.split("/");
  if (parts.some(part => !part || part === "." || part === "..")) throw new Error("资源包路径越界");
  return parts.join("/");
}

export function assertAllowedPackFile(path: string, declaredHtmlSvg = false): void {
  const ext = extensionOf(path);
  if (BLOCKED_EXTENSIONS.has(ext) && !((ext === ".html" || ext === ".htm" || ext === ".svg") && declaredHtmlSvg))
    throw new Error("资源包包含不允许的文件类型");
  if (!PACK_ALLOWED_EXTENSIONS.has(ext) && !((ext === ".html" || ext === ".svg") && declaredHtmlSvg))
    throw new Error("资源包包含不允许的文件类型");
}

async function readCatalog(path: string): Promise<PackCatalog> {
  try {
    return packCatalogSchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { format: "forma-pack-catalog@1", packs: [] };
    throw error;
  }
}

export class PackManager {
  readonly dataDir: string;
  readonly catalogPath: string;
  readonly root: string;
  private readonly allowedHosts: string[];
  private readonly fetchImpl: (input: string | URL, init?: RequestInit) => Promise<Response>;
  private readonly lookupImpl?: PackLookup;
  private readonly allowLocalHttp: boolean;
  private readonly runtimeBaseUrl?: string;
  private readonly fileLimit: number;
  private readonly totalBytesLimit: number;
  private readonly inflight = new Map<string, Promise<PackStatus>>();
  private readonly received = new Map<string, number>();
  private catalogCache: PackCatalog | undefined;

  constructor(options: PackManagerOptions) {
    this.dataDir = resolvePackDataDir(options.dataDir);
    this.catalogPath = resolve(options.catalogPath);
    this.root = packsRoot(this.dataDir);
    this.allowedHosts = options.allowedHosts ?? (process.env["FORMA_PACK_ALLOWED_HOSTS"] ?? "").split(",").map(item => item.trim()).filter(Boolean);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.lookupImpl = options.lookupImpl;
    this.allowLocalHttp = options.allowLocalHttp ?? (process.env["FORMA_PACK_ALLOW_LOCAL"] === "1" || process.env["FORMA_PACK_ALLOW_LOCAL"] === "true");
    this.runtimeBaseUrl = options.baseUrl;
    this.fileLimit = options.fileLimit ?? PACK_FILE_LIMIT;
    this.totalBytesLimit = options.totalBytesLimit ?? PACK_TOTAL_BYTES_LIMIT;
  }

  cacheDir(pack: PackManifest): string {
    return resolve(this.root, packCacheKey(pack));
  }

  async catalog(): Promise<PackCatalog> {
    this.catalogCache = await readCatalog(this.catalogPath);
    return this.catalogCache;
  }

  async find(pack_id: string, version?: string): Promise<PackManifest | undefined> {
    const packs = (await this.catalog()).packs.filter(pack => pack.pack_id === pack_id && (!version || pack.version === version));
    return packs[0];
  }

  packForResource(resourceId: string, catalog?: PackCatalog): PackManifest | undefined {
    const packs = catalog?.packs ?? this.catalogCache?.packs ?? [];
    return packs.find(pack => pack.resource_ids?.includes(resourceId));
  }

  packForLocalRef(ref: string, catalog?: PackCatalog): PackManifest | undefined {
    const packs = catalog?.packs ?? this.catalogCache?.packs ?? [];
    return packs.find(pack => pack.local_refs?.includes(ref) || pack.files.some(file => file.asset === ref || file.path === ref));
  }

  async list(): Promise<PackStatus[]> {
    const catalog = await this.catalog();
    return Promise.all(catalog.packs.map(pack => this.statusOf(pack)));
  }

  async status(pack_id: string, version?: string): Promise<PackStatus> {
    const pack = await this.find(pack_id, version);
    if (!pack) throw new Error("找不到资源包");
    return this.statusOf(pack);
  }

  async ensure(pack_id: string, version?: string): Promise<PackStatus> {
    const pack = await this.find(pack_id, version);
    if (!pack) throw new Error("找不到资源包");
    const key = pack.pack_id + "@" + pack.version;
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const task = this.install(pack).finally(() => this.inflight.delete(key));
    this.inflight.set(key, task);
    return task;
  }

  async importArchive(pack_id: string, archive: Uint8Array | string, version?: string): Promise<PackStatus> {
    const pack = await this.find(pack_id, version);
    if (!pack) throw new Error("找不到资源包");
    const bytes = typeof archive === "string" ? new Uint8Array(await readFile(archive)) : archive;
    if (bytes.byteLength !== pack.bytes) throw new Error("资源包大小不符");
    if (sha256(bytes) !== pack.sha256) throw new Error("资源包校验失败");
    return this.installBytes(pack, bytes);
  }

  async distribution() {
    return resolvePackDistribution({ dataDir: this.dataDir, runtimeBaseUrl: this.runtimeBaseUrl });
  }

  localOnly(pack: PackManifest): boolean {
    return isLocalOnlyPackUri(pack.uri);
  }

  async cleanup(referenced: Iterable<string> = []): Promise<{ removed: string[]; kept: number }> {
    const catalog = await this.catalog();
    const keep = new Set(catalog.packs.map(pack => packCacheKey(pack)));
    for (const key of referenced) keep.add(key);
    await mkdir(this.root, { recursive: true });
    const removed: string[] = [];
    for (const name of await readdir(this.root).catch(() => [] as string[])) {
      if (name.endsWith(".part") || name.endsWith(".extracting")) {
        await rm(resolve(this.root, name), { recursive: true, force: true });
        removed.push(name);
        continue;
      }
      if (!keep.has(name)) {
        await rm(resolve(this.root, name), { recursive: true, force: true });
        removed.push(name);
      }
    }
    return { removed, kept: keep.size };
  }

  async resolve(ref: string): Promise<ResolvedAsset> {
    const logical = parsePackRef(ref);
    if (logical?.pack_id && logical.version && logical.asset) {
      const pack = await this.find(logical.pack_id, logical.version);
      if (!pack) return { ref, state: "broken", missing_pack: undefined };
      const status = await this.statusOf(pack);
      if (status.state !== "installed") return { ref, state: status.state, missing_pack: status.missing_pack };
      const file = pack.files.find(item => item.path === logical.asset || item.asset === logical.asset);
      if (!file) return { ref, state: "broken", missing_pack: missingPackInfo(pack, "broken") };
      const path = resolve(this.cacheDir(pack), file.path);
      return { ref, state: "installed", path, url: `/packs/${packCacheKey(pack)}/${file.path}` };
    }
    const catalog = await this.catalog();
    const pack = this.packForLocalRef(ref, catalog);
    if (!pack) return { ref, state: "local" };
    const status = await this.statusOf(pack);
    if (status.state === "installed") {
      const file = pack.files.find(item => pack.local_refs?.includes(ref) || item.path === ref) ?? pack.files[0]!;
      return { ref, state: "installed", path: resolve(this.cacheDir(pack), file.path), url: `/packs/${packCacheKey(pack)}/${file.path}` };
    }
    return { ref, state: status.state, missing_pack: status.missing_pack };
  }

  servePath(urlPath: string): string | undefined {
    if (!urlPath.startsWith("/packs/")) return;
    const rest = decodeURIComponent(urlPath.slice("/packs/".length));
    const slash = rest.indexOf("/");
    if (slash <= 0) return;
    const key = rest.slice(0, slash);
    const file = assertSafePackPath(rest.slice(slash + 1));
    if (!/^[a-z0-9][a-z0-9._-]*@[a-f0-9]{12}$/.test(key)) return;
    const full = resolve(this.root, key, file);
    return inside(this.root, full) ? full : undefined;
  }

  private async statusOf(pack: PackManifest): Promise<PackStatus> {
    const key = pack.pack_id + "@" + pack.version;
    if (this.inflight.has(key)) {
      return { ...this.baseStatus(pack, "downloading"), missing_pack: missingPackInfo(pack, "downloading"), received_bytes: this.received.get(key) ?? 0 };
    }
    const verified = await this.verifyInstalled(pack);
    if (verified === "installed") return this.baseStatus(pack, "installed");
    if (verified === "broken") return { ...this.baseStatus(pack, "broken"), missing_pack: missingPackInfo(pack, "broken") };
    return { ...this.baseStatus(pack, "available"), missing_pack: missingPackInfo(pack, "available") };
  }

  private baseStatus(pack: PackManifest, state: PackState): PackStatus {
    return {
      pack_id: pack.pack_id, version: pack.version, kind: pack.kind, bytes: pack.bytes, sha256: pack.sha256,
      state, cache_key: packCacheKey(pack), files: pack.files.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
    };
  }

  private async verifyInstalled(pack: PackManifest): Promise<"installed" | "available" | "broken"> {
    const dir = this.cacheDir(pack);
    try {
      const stamp = JSON.parse(await readFile(resolve(dir, ".forma-pack.json"), "utf8")) as Stamp;
      if (stamp.sha256 !== pack.sha256 || stamp.pack_id !== pack.pack_id || stamp.version !== pack.version) return "broken";
      for (const file of pack.files) {
        const path = resolve(dir, file.path);
        if (!inside(dir, path)) return "broken";
        const hashed = await hashFile(path);
        if (hashed.bytes !== file.bytes || hashed.sha256 !== file.sha256) return "broken";
      }
      return "installed";
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT" ? "available" : "broken";
    }
  }

  private async install(pack: PackManifest): Promise<PackStatus> {
    packManifestSchema.parse(pack);
    const current = await this.verifyInstalled(pack);
    if (current === "installed") return this.baseStatus(pack, "installed");
    if (isLocalOnlyPackUri(pack.uri)) throw new Error("该资源包没有远程地址，请导入本地 zip");
    const distribution = await this.distribution();
    const downloadUrl = resolvePackDownloadUrl(pack.uri, distribution.base_url);
    const hosts = defaultAllowedPackHosts(distribution.base_url, [...this.allowedHosts, ...(pack.registry?.allowed_hosts ?? [])]);
    await mkdir(this.root, { recursive: true });
    const key = packCacheKey(pack);
    const part = resolve(this.root, key + ".part");
    await rm(part, { force: true });
    try {
      const response = await fetchPackArchive(downloadUrl, {
        allowLocalHttp: this.allowLocalHttp,
        allowedHosts: hosts,
        baseUrl: distribution.base_url,
        fetchImpl: this.fetchImpl,
        lookupImpl: this.lookupImpl,
      });
      if (!response.ok || !response.body) throw new Error("资源包下载失败");
      const length = Number(response.headers.get("content-length"));
      if (Number.isFinite(length) && length > 0 && length !== pack.bytes) throw new Error("资源包大小不符");
      const progressKey = pack.pack_id + "@" + pack.version;
      this.received.set(progressKey, 0);
      const writer = createWriteStream(part);
      const reader = Readable.fromWeb(response.body as never);
      reader.on("data", (chunk: Buffer | string) => {
        this.received.set(progressKey, (this.received.get(progressKey) ?? 0) + (typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.length));
      });
      try {
        await pipeline(reader, writer);
      } finally {
        this.received.delete(progressKey);
      }
      const downloaded = await hashFile(part);
      if (downloaded.bytes !== pack.bytes || downloaded.sha256 !== pack.sha256) throw new Error("资源包校验失败");
      return await this.installFromPart(pack, part);
    } catch (error) {
      await rm(part, { force: true });
      throw error;
    }
  }

  private async installBytes(pack: PackManifest, bytes: Uint8Array): Promise<PackStatus> {
    packManifestSchema.parse(pack);
    const current = await this.verifyInstalled(pack);
    if (current === "installed") return this.baseStatus(pack, "installed");
    await mkdir(this.root, { recursive: true });
    const part = resolve(this.root, packCacheKey(pack) + ".part");
    await rm(part, { force: true });
    try {
      await writeFile(part, bytes);
      return await this.installFromPart(pack, part);
    } catch (error) {
      await rm(part, { force: true });
      throw error;
    }
  }

  private async installFromPart(pack: PackManifest, part: string): Promise<PackStatus> {
    const extracting = resolve(this.root, packCacheKey(pack) + ".extracting");
    const dest = this.cacheDir(pack);
    await rm(extracting, { recursive: true, force: true });
    try {
      await mkdir(extracting, { recursive: true });
      const archive = Boolean(pack.archive) || pack.uri.toLowerCase().endsWith(".zip") || pack.files.length > 1;
      if (archive) {
        await extractPackArchive(part, extracting, pack, this.fileLimit, this.totalBytesLimit);
      } else {
        const file = pack.files[0]!;
        assertSafePackPath(file.path);
        assertAllowedPackFile(file.path);
        const target = resolve(extracting, file.path);
        if (!inside(extracting, target)) throw new Error("资源包路径越界");
        await mkdir(dirname(target), { recursive: true });
        await rename(part, target);
        const hashed = await hashFile(target);
        if (hashed.bytes !== file.bytes || hashed.sha256 !== file.sha256) throw new Error("资源包文件校验失败");
      }
      const stamp: Stamp = { pack_id: pack.pack_id, version: pack.version, sha256: pack.sha256, bytes: pack.bytes, files: pack.files };
      await writeFile(resolve(extracting, ".forma-pack.json"), JSON.stringify(stamp));
      await rm(dest, { recursive: true, force: true });
      await rename(extracting, dest);
      await rm(part, { force: true });
      return this.baseStatus(pack, "installed");
    } catch (error) {
      await rm(extracting, { recursive: true, force: true });
      throw error;
    }
  }
}

async function extractPackArchive(archivePath: string, dest: string, pack: PackManifest, fileLimit: number, totalBytesLimit: number): Promise<void> {
  const bytes = new Uint8Array(await readFile(archivePath));
  const reader = new ZipReader(new Uint8ArrayReader(bytes), { useWebWorkers: false, checkCrc32: true });
  try {
    const entries = (await reader.getEntries()).filter((entry): entry is FileEntry => !entry.directory);
    if (entries.length > fileLimit) throw new Error("资源包文件数量超过上限");
    let total = 0;
    const declared = new Map(pack.files.map(file => [file.path, file]));
    const seen = new Set<string>();
    for (const entry of entries) {
      if (entry.symlink) throw new Error("资源包不允许符号链接");
      const path = assertSafePackPath(entry.filename);
      const declaredFile = declared.get(path);
      const htmlSvg = Boolean(declaredFile && /\.(html?|svg)$/i.test(path));
      assertAllowedPackFile(path, htmlSvg);
      if (!declaredFile) throw new Error("资源包包含未声明文件");
      const target = resolve(dest, path);
      if (!inside(dest, target)) throw new Error("资源包路径越界");
      const chunks: Uint8Array[] = [];
      let size = 0;
      await entry.getData(new WritableStream<Uint8Array>({
        write(chunk) {
          size += chunk.byteLength;
          total += chunk.byteLength;
          if (size > declaredFile.bytes || total > totalBytesLimit) throw new Error("资源包解压大小超过上限");
          chunks.push(chunk);
        },
      }));
      if (size !== declaredFile.bytes) throw new Error("资源包文件大小不符");
      const body = concat(chunks, size);
      if (sha256(body) !== declaredFile.sha256) throw new Error("资源包文件校验失败");
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, body);
      seen.add(path);
    }
    for (const file of pack.files) if (!seen.has(file.path)) throw new Error("资源包缺少声明文件");
  } finally {
    await reader.close();
  }
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}

const managers = new Map<string, PackManager>();

export function getPackManager(options: PackManagerOptions): PackManager {
  const key = resolvePackDataDir(options.dataDir) + "\0" + resolve(options.catalogPath);
  const existing = managers.get(key);
  if (existing) return existing;
  const created = new PackManager(options);
  managers.set(key, created);
  return created;
}

export function packManagerFor(libraryDir: string, dataDir: string, extra: Partial<PackManagerOptions> = {}): PackManager {
  return getPackManager({
    dataDir,
    catalogPath: resolve(libraryDir, "packs/catalog.json"),
    ...extra,
  });
}
