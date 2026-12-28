import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { extname, relative, resolve, sep } from "node:path";
import { BlobWriter, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";
import { PACK_ALLOWED_EXTENSIONS, PACK_FILE_LIMIT, PACK_TOTAL_BYTES_LIMIT } from "./pack-manager";
import { packCatalogSchema, packIdSchema, type PackKind, type PackManifest } from "../shared/resource-pack";

export type PackExportOptions = {
  libraryDir: string;
  outDir: string;
  baseUrl?: string;
  minBytes?: number;
  version?: string;
  exclude?: string[];
};

export const DEFAULT_PACK_EXPORT_EXCLUDES = ["local-*", "local-boris.*", "nopia-anime-fx"];

export type PackExportSkip = { path: string; reason: string };

export type PackExportResult = {
  catalog: { format: "forma-pack-catalog@1"; packs: PackManifest[] };
  archives: { pack_id: string; file: string; bytes: number; sha256: string }[];
  skipped: PackExportSkip[];
};

const SOUND = new Set([".mp3", ".wav", ".ogg", ".m4a", ".flac", ".opus"]);
const IMAGE = new Set([".png", ".jpg", ".jpeg", ".webp", ".hdr", ".ktx2"]);
const MODEL = new Set([".glb", ".gltf", ".vrm", ".bin"]);

function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function packIdOf(name: string): string | undefined {
  const id = name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return packIdSchema.safeParse(id).success ? id : undefined;
}

function globMatch(pattern: string, value: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp("^" + escaped + "$", "i").test(value);
}

export function isExcludedPackPath(path: string, exclude: string[] = DEFAULT_PACK_EXPORT_EXCLUDES): boolean {
  const normalized = path.replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  const names = [normalized, ...parts, parts[parts.length - 1] ?? ""];
  return exclude.some(pattern => names.some(name => globMatch(pattern, name) || globMatch(pattern, name.replace(/\.[^.]+$/, ""))));
}

function kindOf(files: { path: string }[]): PackKind {
  const ext = files.map(file => extname(file.path).toLowerCase());
  if (ext.some(item => MODEL.has(item))) return "model";
  if (ext.some(item => SOUND.has(item))) return "sound";
  if (ext.some(item => IMAGE.has(item))) return "image";
  return "guide";
}

async function walkFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walkFiles(path));
    else if (entry.isFile()) out.push(path);
  }
  return out.sort();
}

async function zipFiles(files: { path: string; bytes: Uint8Array }[]): Promise<Uint8Array> {
  const writer = new ZipWriter(new BlobWriter("application/zip"), { useWebWorkers: false });
  const stamp = new Date(0);
  for (const file of files) {
    await writer.add(file.path, new Uint8ArrayReader(file.bytes), { lastModDate: stamp });
  }
  const blob = await writer.close();
  return new Uint8Array(await blob.arrayBuffer());
}

export async function exportLibraryPacks(options: PackExportOptions): Promise<PackExportResult> {
  const libraryDir = resolve(options.libraryDir);
  const assetsDir = resolve(libraryDir, "guides/design-assets");
  const outDir = resolve(options.outDir);
  const minBytes = options.minBytes ?? 64 * 1024;
  const version = options.version ?? "1";
  const exclude = [...DEFAULT_PACK_EXPORT_EXCLUDES, ...(options.exclude ?? [])];
  await mkdir(outDir, { recursive: true });

  const skipped: PackExportSkip[] = [];
  const packs: PackManifest[] = [];
  const archives: PackExportResult["archives"] = [];

  let entries: string[] = [];
  try { entries = (await readdir(assetsDir, { withFileTypes: true })).filter(item => item.isDirectory()).map(item => item.name).sort(); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  for (const name of entries) {
    const pack_id = packIdOf(name);
    if (!pack_id) {
      skipped.push({ path: `guides/design-assets/${name}`, reason: "目录名不能作为 pack_id" });
      continue;
    }
    if (isExcludedPackPath(name, exclude) || isExcludedPackPath(pack_id, exclude)) {
      skipped.push({ path: `guides/design-assets/${name}`, reason: "本地或排除名单中的资源包不会导出到公开发布" });
      continue;
    }
    const dir = resolve(assetsDir, name);
    const packed: { path: string; bytes: Uint8Array; sha256: string }[] = [];
    for (const file of await walkFiles(dir)) {
      const rel = relative(dir, file).split(sep).join("/");
      const ext = extname(rel).toLowerCase();
      if (isExcludedPackPath(rel, exclude) || isExcludedPackPath(`${name}/${rel}`, exclude)) {
        skipped.push({ path: `guides/design-assets/${name}/${rel}`, reason: "本地或排除名单中的文件不会导出到公开发布" });
        continue;
      }
      if (!PACK_ALLOWED_EXTENSIONS.has(ext)) {
        skipped.push({ path: `guides/design-assets/${name}/${rel}`, reason: "扩展名不在资源包允许列表中" });
        continue;
      }
      const bytes = new Uint8Array(await readFile(file));
      packed.push({ path: rel, bytes, sha256: sha256(bytes) });
    }
    if (!packed.length) continue;
    const total = packed.reduce((sum, file) => sum + file.bytes.byteLength, 0);
    if (total < minBytes) {
      skipped.push({ path: `guides/design-assets/${name}`, reason: `体积 ${total} 小于导出阈值 ${minBytes}` });
      continue;
    }
    if (packed.length > PACK_FILE_LIMIT) {
      skipped.push({ path: `guides/design-assets/${name}`, reason: "文件数量超过资源包上限" });
      continue;
    }
    if (total > PACK_TOTAL_BYTES_LIMIT) {
      skipped.push({ path: `guides/design-assets/${name}`, reason: "体积超过资源包上限" });
      continue;
    }
    const zip = await zipFiles(packed);
    const digest = sha256(zip);
    const filename = `${pack_id}@${digest.slice(0, 12)}.zip`;
    await writeFile(resolve(outDir, filename), zip);
    const local_refs = packed.map(file => `/guides/design-assets/${name}/${file.path}`);
    const manifest: PackManifest = {
      pack_id, version, kind: kindOf(packed), bytes: zip.byteLength, sha256: digest,
      uri: filename, archive: true,
      files: packed.map(file => ({ path: file.path, bytes: file.bytes.byteLength, sha256: file.sha256 })),
      resource_ids: [pack_id],
      local_refs: local_refs.slice(0, 64),
    };
    packs.push(manifest);
    archives.push({ pack_id, file: filename, bytes: zip.byteLength, sha256: digest });
  }

  const catalog = packCatalogSchema.parse({ format: "forma-pack-catalog@1", packs });
  await writeFile(resolve(outDir, "catalog.json"), JSON.stringify(catalog, null, 2) + "\n");
  await writeFile(resolve(outDir, "export-report.json"), JSON.stringify({
    format: "forma-pack-export@1",
    library: relative(resolve(libraryDir, ".."), libraryDir) || "library",
    base_url: options.baseUrl ?? null,
    exclude,
    archives, skipped,
  }, null, 2) + "\n");
  return { catalog, archives, skipped };
}
