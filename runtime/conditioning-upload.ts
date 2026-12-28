import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { AssetRef } from "../shared/media-providers";

const DATA_URL = /^data:(image\/png|image\/jpeg|image\/webp);base64,([A-Za-z0-9+/]+=*)$/;
const NAME = /^(start|end|thumb|guide)[a-z0-9._-]{0,40}\.(png|jpg|jpeg|webp|mp4)$/i;

function pngSize(bytes: Buffer) {
  if (bytes.length < 24 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return;
  return { mime: "image/png" as const, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function jpegSize(bytes: Buffer) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1]!;
    const size = bytes.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { mime: "image/jpeg" as const, height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + size;
  }
}

export async function writeConditioningUpload(
  artifactRoot: string,
  name: string,
  dataUrl: string,
): Promise<AssetRef> {
  if (!NAME.test(name) || name.includes("..")) throw new Error("条件素材文件名无效");
  const match = DATA_URL.exec(dataUrl);
  if (!match) throw new Error("条件素材必须是 PNG、JPEG 或 WebP 数据");
  const bytes = Buffer.from(match[2]!, "base64");
  if (!bytes.length) throw new Error("条件素材为空");
  const probed = pngSize(bytes) ?? jpegSize(bytes);
  if (!probed) throw new Error("静帧必须是 PNG 或 JPEG");
  if (Math.max(probed.width, probed.height) > 1280) throw new Error("静帧长边不能超过 1280px");
  await mkdir(artifactRoot, { recursive: true });
  const rel = name.toLowerCase().endsWith(".png") || probed.mime === "image/png"
    ? name.replace(/\.(jpe?g|webp)$/i, ".png")
    : name;
  const path = resolve(artifactRoot, rel);
  if (!path.startsWith(resolve(artifactRoot))) throw new Error("条件素材路径越出项目产物目录");
  await writeFile(path, bytes);
  return {
    rel_path: rel,
    mime: probed.mime,
    bytes: bytes.length,
    width: probed.width,
    height: probed.height,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
