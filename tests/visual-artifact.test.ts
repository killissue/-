import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileRecord, validateArtifact } from "../shared/visual-artifact.mjs";

const fixtureRoot = resolve(import.meta.dir, "../work");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0p8AAAAASUVORK5CYII=", "base64");

async function frameFixture() {
  mkdirSync(fixtureRoot, { recursive: true });
  const root = mkdtempSync(resolve(fixtureRoot, "visual-artifact-test-"));
  writeFileSync(resolve(root, "frame.png"), png);
  writeFileSync(resolve(root, "source.mjs"), "// fixture source\n");
  const artifact = {
    schema_version: "0.1", artifact_id: "test-frame", revision: 1, kind: "image_sequence",
    producer: { name: "test", version: "1" }, entrypoint: "frame.png",
    asset_refs: [{ ...await fileRecord(root, "frame.png"), frame: 5 }],
    dependencies: [await fileRecord(root, "source.mjs")], start_frame: 5, duration_frames: 1,
    timebase: { fps_num: 30, fps_den: 1 }, width: 1, height: 1, alpha_mode: "opaque",
    color_space: "srgb", coordinate_space: "image-pixels-top-left",
    render_mode: "baked", validation_status: "pending",
  };
  return { root, artifact };
}

test("validates actual PNG dimensions, continuity, source hashes and the shared timing", async () => {
  const { root, artifact } = await frameFixture();
  expect((await validateArtifact(root, artifact)).validation_status).toBe("verified");
  await expect(validateArtifact(root, { ...artifact, duration_frames: 2 })).rejects.toThrow("Incomplete frame sequence");
  await expect(validateArtifact(root, { ...artifact, width: 2 })).rejects.toThrow("PNG dimensions");
  await expect(validateArtifact(root, { ...artifact, timebase: { fps_num: 30, fps_den: 0 } })).rejects.toThrow();
  await expect(validateArtifact(root, { ...artifact, color_space: "unknown" })).rejects.toThrow();
  await expect(validateArtifact(root, artifact, {
    expected: { ...artifact, timebase: { fps_num: 24, fps_den: 1 } },
  })).rejects.toThrow("timebase");
  await expect(validateArtifact(root, { ...artifact, dependencies: [{ ...artifact.dependencies[0], path: "missing.mjs" }] })).rejects.toThrow();
  writeFileSync(resolve(root, "source.mjs"), "// changed source\n");
  await expect(validateArtifact(root, artifact)).rejects.toThrow("SHA256 mismatch");
});

test("rejects traversal, absolute references and directory junction escapes", async () => {
  const { root, artifact } = await frameFixture();
  const external = mkdtempSync(resolve(fixtureRoot, "visual-artifact-outside-"));
  writeFileSync(resolve(external, "source.mjs"), "// fixture source\n");
  symlinkSync(external, resolve(root, "outside"), "junction");
  for (const path of ["../source.mjs", "C:/source.mjs", "frames\\source.mjs", "outside/source.mjs"]) {
    await expect(validateArtifact(root, {
      ...artifact, dependencies: [{ ...artifact.dependencies[0], path }],
    })).rejects.toThrow(/portable path|escapes its directory/);
  }
});

test("requires actual MP4 probe data and rejects a frame rate mismatch", async () => {
  const { root, artifact } = await frameFixture();
  writeFileSync(resolve(root, "video.mp4"), "unit fixture for mocked probe");
  const video = {
    ...artifact, kind: "video", color_space: "bt709", entrypoint: "video.mp4",
    asset_refs: [await fileRecord(root, "video.mp4")],
  };
  await expect(validateArtifact(root, video)).rejects.toThrow("actual media probe");
  const metadata = {
    width: 1, height: 1, nb_read_frames: "1", codec_name: "h264", r_frame_rate: "30/1", avg_frame_rate: "30/1",
    duration: "0.033333", pix_fmt: "yuv420p", color_space: "bt709", color_transfer: "bt709", color_primaries: "bt709",
  };
  expect((await validateArtifact(root, video, { probeVideo: async () => metadata })).validation_status).toBe("verified");
  await expect(validateArtifact(root, video, {
    probeVideo: async () => ({ ...metadata, avg_frame_rate: "24/1" }),
  })).rejects.toThrow("timing");
});
