import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Database } from "bun:sqlite";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { degradeConditioningPacket, packetDigestInput } from "../shared/media-providers";
import { validateConditioningAsset } from "../runtime/media-assets";
import { resetMediaJobGuards, runMediaJob } from "../runtime/media-jobs";
import { readVideoSecrets, writeVideoSecrets } from "../runtime/media-secrets";
import { assertExternalVideoUrl } from "../runtime/media-ssrf";
import { writeConditioningPacket } from "../runtime/story-conditioning-export";

const root = resolve(import.meta.dir, "..");

function png1x1() {
  return Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
}

function assetFrom(rel: string, bytes: Buffer, width: number, height: number, mime: string) {
  return {
    rel_path: rel, mime, bytes: bytes.length, width, height,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

test("conditioning-packet schema stays free of three and degrades guide video", () => {
  const source = readFileSync(resolve(root, "shared/media-providers.ts"), "utf8");
  expect(source).not.toMatch(/from ["']three["']/);
  expect(readFileSync(resolve(root, "runtime/media-jobs.ts"), "utf8")).not.toMatch(/three|story-stage/);
  const packet = {
    schema_version: "conditioning-packet@1" as const,
    source: { kind: "story_stage" as const, stage_revision: 1, start_sec: 0, end_sec: 1, contains_local_only: false },
    pass: "clay" as const,
    assets: {
      start_frame: assetFrom("start.png", png1x1(), 1, 1, "image/png"),
      guide_video: { ...assetFrom("guide.mp4", Buffer.from("ftyp"), 640, 360, "video/mp4"), duration_sec: 1 },
    },
    camera_summary: { camera_move: "推近", subject_framing: "中景" },
    packet_sha256: "a".repeat(64),
  };
  const degraded = degradeConditioningPacket(packet, ["start_frame", "end_frame", "camera_summary"]);
  expect(degraded.degraded).toBe(true);
  expect(degraded.packet.assets.guide_video).toBeUndefined();
  expect(degraded.packet.assets.start_frame?.rel_path).toBe("start.png");
  expect(packetDigestInput(packet)).toContain("clay");
});

test("secrets stay in a 0o600 file and never enter SQLite", async () => {
  const dir = testDir("media-secrets");
  const app = await createApplication(root, dir, false);
  try {
    writeVideoSecrets(dir, { api_key: "super-secret-key", base_url: "https://video.example.test/v1" });
    const mode = statSync(resolve(dir, "video-provider.secrets")).mode & 0o777;
    expect(mode).toBe(0o600);
    expect(readVideoSecrets(dir, {}).api_key).toBe("super-secret-key");
    const db = new Database(app.databasePath, { readonly: true });
    const dump = JSON.stringify(db.query("SELECT name FROM sqlite_master").all())
      + JSON.stringify(db.query("SELECT * FROM settings").all())
      + JSON.stringify(db.query("SELECT * FROM op_logs").all());
    db.close();
    expect(dump).not.toContain("super-secret-key");
    const backup = app.backup();
    expect(readFileSync(backup.path).includes(Buffer.from("super-secret-key"))).toBe(false);
  } finally { app.reader.raw.close(); app.raw.close(); }
});

test("SSRF rejects loopback, private and metadata addresses", () => {
  expect(() => assertExternalVideoUrl("http://example.com")).toThrow("HTTPS");
  expect(() => assertExternalVideoUrl("https://127.0.0.1/v1")).toThrow();
  expect(() => assertExternalVideoUrl("https://localhost/v1")).toThrow();
  expect(() => assertExternalVideoUrl("https://192.168.1.8/v1")).toThrow();
  expect(() => assertExternalVideoUrl("https://169.254.169.254/latest")).toThrow();
  expect(assertExternalVideoUrl("https://video.example.test/v1").hostname).toBe("video.example.test");
});

test("conditioning assets enforce magic bytes, size and dimensions", async () => {
  const dir = testDir("media-assets");
  mkdirSync(dir, { recursive: true });
  const png = png1x1();
  writeFileSync(resolve(dir, "start.png"), png);
  const good = assetFrom("start.png", png, 1, 1, "image/png");
  await expect(validateConditioningAsset(dir, good, "image")).resolves.toMatchObject({ width: 1, height: 1 });
  writeFileSync(resolve(dir, "bad.bin"), Buffer.from("not-an-image"));
  await expect(validateConditioningAsset(dir, assetFrom("bad.bin", Buffer.from("not-an-image"), 1, 1, "image/png"), "image")).rejects.toThrow("PNG");
  await expect(validateConditioningAsset(dir, { ...good, width: 2000, height: 2000 }, "image")).rejects.toThrow();
  await expect(validateConditioningAsset(dir, { ...good, rel_path: "../secret.png" }, "image")).rejects.toThrow();
});

test("local-only packets stay blocked and packet hashes hit the idempotency cache", async () => {
  resetMediaJobGuards();
  const dir = testDir("media-jobs");
  const artifacts = resolve(dir, "conditioning");
  mkdirSync(artifacts, { recursive: true });
  const png = png1x1();
  writeFileSync(resolve(artifacts, "start.png"), png);
  writeVideoSecrets(dir, { api_key: "job-secret", base_url: "https://video.example.test/v1" });
  const start = assetFrom("start.png", png, 1, 1, "image/png");
  await writeConditioningPacket({
    artifact_root: artifacts, stage_revision: 2, start_sec: 0, end_sec: 1,
    contains_local_only: true, start_frame: start, camera_summary: { subject_framing: "中景" },
  });
  let calls = 0;
  const transport = async () => {
    calls += 1;
    return { job_id: "job-1", status: "queued" as const };
  };
  await expect(runMediaJob(dir, {
    project_id: 1, packet_path: "packet.json", artifact_root: artifacts,
  }, transport, async () => ["1.1.1.1"])).rejects.toThrow("本地限定");
  await writeConditioningPacket({
    artifact_root: artifacts, stage_revision: 2, start_sec: 0, end_sec: 1,
    contains_local_only: false, start_frame: start, camera_summary: { subject_framing: "中景" },
  });
  const first = await runMediaJob(dir, {
    project_id: 1, packet_path: "packet.json", artifact_root: artifacts,
  }, transport, async () => ["1.1.1.1"]) as { cache_hit: boolean };
  const second = await runMediaJob(dir, {
    project_id: 1, packet_path: "packet.json", artifact_root: artifacts,
  }, transport, async () => ["1.1.1.1"]) as { cache_hit: boolean };
  expect(first.cache_hit).toBe(false);
  expect(second.cache_hit).toBe(true);
  expect(calls).toBe(1);
  const reroll = await runMediaJob(dir, {
    project_id: 1, packet_path: "packet.json", artifact_root: artifacts, force_reroll: true, seed: 9,
  }, transport, async () => ["1.1.1.1"]) as { cache_hit: boolean };
  expect(reroll.cache_hit).toBe(false);
  expect(calls).toBe(2);
});
