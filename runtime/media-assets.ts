import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { conditioningAssetRefSchema, type AssetRef } from "../shared/media-providers";

const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_MAX_EDGE = 1280;
const VIDEO_MAX_BYTES = 25 * 1024 * 1024;
const VIDEO_MAX_SEC = 10;
const VIDEO_MAX_EDGE = 720;

export type ProbedAsset = AssetRef & { kind: "image" | "video" };

function confined(root: string, rel: string) {
  if (!rel || rel.startsWith("/") || rel.includes("\\") || rel.split("/").some(part => !part || part === "." || part === ".."))
    throw new Error("条件素材路径越出项目产物目录");
  return resolve(root, rel);
}

function pngSize(bytes: Buffer) {
  if (bytes.length < 24 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return;
  return { mime: "image/png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function jpegSize(bytes: Buffer) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1]!;
    const size = bytes.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { mime: "image/jpeg", height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + size;
  }
}

function webpSize(bytes: Buffer) {
  if (bytes.length < 30 || bytes.subarray(0, 4).toString() !== "RIFF" || bytes.subarray(8, 12).toString() !== "WEBP") return;
  const chunk = bytes.subarray(12, 16).toString();
  if (chunk === "VP8X" && bytes.length >= 30) {
    const width = 1 + bytes.readUIntLE(24, 3);
    const height = 1 + bytes.readUIntLE(27, 3);
    return { mime: "image/webp", width, height };
  }
  if (chunk === "VP8 " && bytes.length >= 30) {
    return { mime: "image/webp", width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
}

function hasExif(bytes: Buffer) {
  return bytes.includes(Buffer.from("Exif")) || bytes.includes(Buffer.from("eXIf"));
}

export async function validateConditioningAsset(artifactRoot: string, ref: AssetRef, kind: "image" | "video"): Promise<ProbedAsset> {
  conditioningAssetRefSchema.parse(ref);
  const root = await realpath(artifactRoot);
  const path = confined(root, ref.rel_path);
  const real = await realpath(path);
  const rel = relative(root, real);
  if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) throw new Error("条件素材路径越出项目产物目录");
  const info = await stat(real);
  if (!info.isFile() || info.size <= 0) throw new Error("条件素材不存在");
  const bytes = await readFile(real);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (sha256 !== ref.sha256) throw new Error("条件素材摘要不匹配");
  if (bytes.length !== ref.bytes || info.size !== ref.bytes) throw new Error("条件素材大小不匹配");
  if (kind === "image") {
    if (bytes.length > IMAGE_MAX_BYTES) throw new Error("静帧超过 5 MB");
    const probed = pngSize(bytes) ?? jpegSize(bytes) ?? webpSize(bytes);
    if (!probed) throw new Error("静帧必须是 PNG、JPEG 或 WebP");
    if (hasExif(bytes)) throw new Error("静帧必须去除 EXIF");
    if (probed.width !== ref.width || probed.height !== ref.height) throw new Error("静帧尺寸与声明不符");
    if (Math.max(probed.width, probed.height) > IMAGE_MAX_EDGE) throw new Error("静帧长边不能超过 1280px");
    return { ...ref, mime: probed.mime, kind };
  }
  if (bytes.length > VIDEO_MAX_BYTES) throw new Error("引导视频超过 25 MB");
  if (bytes.subarray(4, 8).toString() !== "ftyp") throw new Error("引导视频必须是 MP4");
  if (ref.mime !== "video/mp4") throw new Error("引导视频 MIME 必须是 video/mp4");
  if ((ref.duration_sec ?? 0) <= 0 || (ref.duration_sec ?? 0) > VIDEO_MAX_SEC) throw new Error("引导视频时长不能超过 10 秒");
  if (Math.max(ref.width, ref.height) > VIDEO_MAX_EDGE) throw new Error("引导视频不能超过 720p");
  return { ...ref, kind };
}

export async function validatePacketAssets(artifactRoot: string, assets: {
  start_frame?: AssetRef; end_frame?: AssetRef; reference_images?: AssetRef[]; guide_video?: AssetRef;
}) {
  if (assets.start_frame) await validateConditioningAsset(artifactRoot, assets.start_frame, "image");
  if (assets.end_frame) await validateConditioningAsset(artifactRoot, assets.end_frame, "image");
  for (const image of assets.reference_images ?? []) await validateConditioningAsset(artifactRoot, image, "image");
  if (assets.guide_video) await validateConditioningAsset(artifactRoot, assets.guide_video, "video");
}
