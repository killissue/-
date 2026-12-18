import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { byteRange } from "../../runtime/file-response";

export const creativePathAssetId = /^[a-f0-9]{64}$/;
export const creativePathAssetLimit = 15 * 1024 * 1024;
const assetFolder = (data: string) => resolve(data, "creative-path-assets");

const mimeByExtension: Readonly<Record<string, string>> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  txt: "text/plain", md: "text/plain", pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  wav: "audio/wav", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", ogg: "audio/ogg", opus: "audio/ogg",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", ogv: "video/ogg",
};
const allowedMime = new Set(Object.values(mimeByExtension));

export type CreativePathAsset = { id: string; name: string; mime: string; size: number };
type LocatedAsset = CreativePathAsset & { path: string };

export class CreativePathAssetError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

function safeDisplayName(name: string): string {
  const withoutPath = name.replace(/\\/g, "/").split("/").at(-1) ?? "";
  // Keep the display filename readable and usable in a Content-Disposition header.
  const clean = new TextDecoder().decode(new TextEncoder().encode(withoutPath))
    .normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  if (!clean || clean === "." || clean === "..") return "";
  const dot = clean.lastIndexOf(".");
  return dot > 0 && clean.length - dot <= 8
    ? [...clean.slice(0, dot)].slice(0, 100).join("") + clean.slice(dot)
    : [...clean].slice(0, 108).join("");
}

function detectMime(name: string, bytes: Buffer): string | null {
  const ext = /\.([a-z\d]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  const type = Object.hasOwn(mimeByExtension, ext) ? mimeByExtension[ext] : undefined;
  if (!type) return null;
  const starts = (...values: number[]) => bytes.length >= values.length && values.every((value, i) => bytes[i] === value);
  const has = (offset: number, marker: string) => bytes.subarray(offset, offset + marker.length).equals(Buffer.from(marker));
  const matches = (() => {
    switch (type) {
      case "image/png": return starts(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10) && has(12, "IHDR");
      case "image/jpeg": return starts(0xff, 0xd8, 0xff);
      case "image/gif": return has(0, "GIF89a") || has(0, "GIF87a");
      case "image/webp": return has(0, "RIFF") && has(8, "WEBP");
      case "application/pdf": return has(0, "%PDF-");
      // Do not extract or execute Office archives. The original is attachment-only.
      case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
        return starts(0x50, 0x4b, 3, 4) && bytes.includes("[Content_Types].xml") && bytes.includes("word/document.xml");
      case "text/plain": {
        try { return !new TextDecoder("utf-8", { fatal: true }).decode(bytes).includes("\u0000"); }
        catch { return false; }
      }
      case "audio/wav": return (has(0, "RIFF") || has(0, "RF64")) && has(8, "WAVE");
      case "audio/mpeg": return has(0, "ID3") || (bytes.length >= 4 && bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe6) === 0xe2);
      case "audio/aac": return bytes.length >= 7 && bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xf6) === 0xf0;
      case "audio/flac": return has(0, "fLaC");
      case "audio/ogg": case "video/ogg": return has(0, "OggS");
      case "audio/mp4": case "video/mp4": case "video/quicktime": return bytes.length >= 12 && has(4, "ftyp");
      case "video/webm": return starts(0x1a, 0x45, 0xdf, 0xa3) && bytes.subarray(4, 4096).includes("webm");
      default: return false;
    }
  })();
  return matches ? type : null;
}

export async function readCreativePathAsset(data: string, id: string): Promise<LocatedAsset | null> {
  if (!creativePathAssetId.test(id)) return null;
  const folder = assetFolder(data);
  const item = resolve(folder, id);
  const path = resolve(item, "bytes");
  const meta = resolve(item, "meta.json");
  try {
    // IDs are never paths from the requester. Refuse filesystem links in this storage bucket.
    if (!(await lstat(folder)).isDirectory() || !(await lstat(item)).isDirectory()) return null;
    const [fileStat, metaStat] = await Promise.all([lstat(path), lstat(meta)]);
    if (!fileStat.isFile() || !metaStat.isFile() || metaStat.size > 4096) return null;
    const value: Partial<CreativePathAsset> | null = JSON.parse(await readFile(meta, "utf8"));
    if (!value || value.id !== id || typeof value.name !== "string" || value.name !== safeDisplayName(value.name)
      || !value.name || typeof value.mime !== "string" || !allowedMime.has(value.mime)
      || typeof value.size !== "number" || value.size !== fileStat.size || value.size <= 0 || value.size > creativePathAssetLimit) return null;
    return { id, name: value.name, mime: value.mime, size: value.size, path };
  } catch (error) {
    if (error instanceof SyntaxError || ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw error;
  }
}

export async function importCreativePathAsset(data: string, file: File): Promise<CreativePathAsset> {
  if (!file.size) throw new CreativePathAssetError("文件为空。", 400);
  if (file.size > creativePathAssetLimit) throw new CreativePathAssetError("单份素材不能超过 15 MiB。", 413);
  const name = safeDisplayName(file.name);
  const bytes = Buffer.from(await file.arrayBuffer());
  const mime = detectMime(name, bytes);
  if (!mime) throw new CreativePathAssetError("文件内容与支持的图片、文档、音频或视频格式不符（不接收网页或 SVG）。", 415);
  const id = createHash("sha256").update(bytes).digest("hex");
  const existing = await readCreativePathAsset(data, id);
  const result = (saved: LocatedAsset) => ({ id, name, mime: saved.mime, size: saved.size });
  if (existing) return result(existing);
  const folder = assetFolder(data);
  await mkdir(folder, { mode: 0o700, recursive: true });
  if (!(await lstat(folder)).isDirectory()) throw new CreativePathAssetError("素材目录不可用。", 400);
  const temp = await mkdtemp(resolve(folder, ".incoming-"));
  const meta = { id, name, mime, size: bytes.length };
  try {
    await writeFile(resolve(temp, "bytes"), bytes, { flag: "wx", mode: 0o600 });
    await writeFile(resolve(temp, "meta.json"), JSON.stringify(meta), { flag: "wx", mode: 0o600 });
    try { await rename(temp, resolve(folder, id)); }
    catch (error) {
      const other = await readCreativePathAsset(data, id);
      if (other) return result(other); // An identical upload won the race.
      throw error;
    }
    return meta;
  } finally {
    await rm(temp, { force: true, recursive: true });
  }
}

function contentDisposition(asset: CreativePathAsset, request: Request) {
  const preview = /^(image|audio|video)\//.test(asset.mime);
  if (preview && !new URL(request.url).searchParams.has("download")) return "inline";
  const encoded = encodeURIComponent(asset.name).replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16).toUpperCase());
  return "attachment; filename*=UTF-8''" + encoded;
}

export async function serveCreativePathAsset(data: string, id: string, request: Request): Promise<Response | null> {
  const asset = await readCreativePathAsset(data, id);
  if (!asset) return null;
  const file = Bun.file(asset.path);
  const headers = {
    "Content-Type": asset.mime === "text/plain" ? "text/plain; charset=utf-8" : asset.mime,
    "Content-Disposition": contentDisposition(asset, request),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "sandbox; default-src 'none'",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "Accept-Ranges": "bytes",
  };
  const range = byteRange(request.headers.get("range"), asset.size);
  if (range === "invalid") return new Response(null, { status:416, headers:{ ...headers, "Content-Range": `bytes */${asset.size}` } });
  if (range) return new Response(request.method === "HEAD" ? null : file.slice(range.start, range.end + 1), {
    status:206, headers:{ ...headers, "Content-Range":`bytes ${range.start}-${range.end}/${asset.size}`, "Content-Length":String(range.end - range.start + 1) },
  });
  return new Response(request.method === "HEAD" ? null : file, {
    headers:{ ...headers, "Content-Length":String(asset.size) },
  });
}
