import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";

const frameNumber = z.number().int().min(0).max(1_000_000);
const positive = z.number().int().min(1).max(1_000_000);
const localRef = z.string().max(240).refine(value =>
  value.split("/").every(part =>
    /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(part) && !part.endsWith(".") &&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:[.]|$)/i.test(part)),
"Expected a portable path relative to the artifact directory");
const fileRef = z.strictObject({ path: localRef, sha256: z.string().regex(/^[0-9a-f]{64}$/) });
const base = z.strictObject({
  schema_version: z.literal("0.1"),
  artifact_id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
  revision: positive,
  producer: z.strictObject({ name: z.string().min(1), version: z.string().min(1) }),
  timebase: z.strictObject({ fps_num: positive, fps_den: positive }),
  start_frame: frameNumber,
  duration_frames: positive,
  width: z.number().int().min(1).max(8192),
  height: z.number().int().min(1).max(8192),
  alpha_mode: z.literal("opaque"),
  coordinate_space: z.literal("image-pixels-top-left"),
  render_mode: z.literal("baked"),
  validation_status: z.enum(["pending", "verified"]),
  dependencies: z.array(fileRef).min(1).max(200),
});

export const visualArtifactSchema = z.discriminatedUnion("kind", [
  base.extend({
    kind: z.literal("image_sequence"),
    color_space: z.literal("srgb"),
    entrypoint: localRef,
    asset_refs: z.array(fileRef.extend({ frame: frameNumber })).min(1).max(1000),
  }),
  base.extend({
    kind: z.literal("video"),
    color_space: z.literal("bt709"),
    entrypoint: localRef,
    asset_refs: z.tuple([fileRef]),
  }),
]).superRefine((artifact, ctx) => {
  const issue = message => ctx.addIssue({ code: "custom", message });
  if (artifact.start_frame + artifact.duration_frames > 1_000_001) issue("Frame interval exceeds limit");
  const paths = [...artifact.asset_refs, ...artifact.dependencies].map(file => file.path.toLowerCase());
  if (new Set(paths).size !== paths.length) issue("Duplicate file reference");
  if (artifact.entrypoint !== artifact.asset_refs[0].path) issue("Entrypoint must be the first asset");
  if (artifact.kind === "image_sequence") {
    if (artifact.asset_refs.length !== artifact.duration_frames) issue("Incomplete frame sequence");
    if (artifact.asset_refs.some((file, index) =>
      file.frame !== artifact.start_frame + index || !file.path.endsWith(".png"))) issue("Frame sequence must be ordered, contiguous PNG files");
  } else if (!artifact.entrypoint.endsWith(".mp4")) issue("Expected MP4 video");
});

export async function sha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function artifactFile(root, ref) {
  const path = await realpath(resolve(root, localRef.parse(ref)));
  const inside = relative(root, path);
  if (!inside || inside === ".." || inside.startsWith("../") || inside.startsWith("..\\") || isAbsolute(inside)) {
    throw new Error(`Artifact path escapes its directory: ${ref}`);
  }
  const info = await stat(path);
  if (!info.isFile() || info.size === 0) throw new Error(`Expected a nonempty file: ${ref}`);
  return path;
}

export async function fileRecord(root, ref) {
  return { path: ref, sha256: await sha256(await artifactFile(await realpath(root), ref)) };
}

async function pngDimensions(path) {
  const file = await open(path, "r");
  try {
    const header = Buffer.alloc(29);
    const { bytesRead } = await file.read(header);
    if (bytesRead !== header.length || header.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
        header.readUInt32BE(8) !== 13 || header.toString("ascii", 12, 16) !== "IHDR") {
      throw new Error(`Invalid PNG header: ${path}`);
    }
    return [header.readUInt32BE(16), header.readUInt32BE(20)];
  } finally {
    await file.close();
  }
}

export async function validateArtifact(directory, declaration, { expected, probeVideo } = {}) {
  const artifact = visualArtifactSchema.parse(declaration);
  const root = await realpath(directory);
  const { fps_num, fps_den } = artifact.timebase;
  if (expected && (
    expected.width !== artifact.width || expected.height !== artifact.height ||
    expected.start_frame !== artifact.start_frame || expected.duration_frames !== artifact.duration_frames ||
    expected.timebase.fps_num * fps_den !== fps_num * expected.timebase.fps_den
  )) throw new Error("Artifact dimensions or timebase differ from the composition");

  for (const record of [...artifact.dependencies, ...artifact.asset_refs]) {
    const path = await artifactFile(root, record.path);
    if (await sha256(path) !== record.sha256) throw new Error(`SHA256 mismatch: ${record.path}`);
    if (artifact.kind === "image_sequence" && "frame" in record) {
      const [width, height] = await pngDimensions(path);
      if (width !== artifact.width || height !== artifact.height) throw new Error(`PNG dimensions differ: ${record.path}`);
    }
  }
  if (artifact.kind === "video") {
    if (!probeVideo) throw new Error("Video validation requires an actual media probe");
    const media = await probeVideo(await artifactFile(root, artifact.entrypoint));
    const fpsMatches = rate => {
      const [n, d] = String(rate).split("/").map(Number);
      return Number.isSafeInteger(n) && Number.isSafeInteger(d) && n > 0 && d > 0 && n * fps_den === d * fps_num;
    };
    const duration = artifact.duration_frames * fps_den / fps_num;
    if (media.codec_name !== "h264" || media.width !== artifact.width || media.height !== artifact.height ||
        Number(media.nb_read_frames) !== artifact.duration_frames || !fpsMatches(media.r_frame_rate) ||
        !fpsMatches(media.avg_frame_rate) || !Number.isFinite(Number(media.duration)) ||
        Math.abs(Number(media.duration) - duration) > 0.001 || media.pix_fmt !== "yuv420p" ||
        [media.color_space, media.color_transfer, media.color_primaries].some(value => value !== "bt709")) {
      throw new Error("MP4 codec, pixel format, dimensions, timing or color metadata differ from the manifest");
    }
  }
  return { ...artifact, validation_status: "verified" };
}
