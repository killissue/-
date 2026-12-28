import { expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { saveVideoProviderSecrets, videoProviderStatus } from "../runtime/video-provider-status";
import { writeConditioningUpload } from "../runtime/conditioning-upload";

const root = resolve(import.meta.dir, "..");
const png1x1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

test("studio and engine routes keep legacy module aliases", () => {
  const source = readFileSync(resolve(root, "client/src/SectionNavigation.tsx"), "utf8");
  expect(source).toContain('today: "overview"');
  expect(source).toContain('review: "runs"');
  expect(source).toContain('queues: "engine-queues"');
  expect(source).toContain('key === "reviews" || key === "compare"');
  expect(source).toContain("STUDIO_NAVIGATION");
  expect(source).toContain("ENGINE_NAVIGATION");
});

test("video provider status never echoes the API key and writes a 0o600 file", async () => {
  const dir = testDir("stage3b-video-provider");
  const app = await createApplication(root, dir, false);
  try {
    const saved = saveVideoProviderSecrets(dir, { api_key: "stage3b-secret-key", base_url: "https://video.example.test/v1" });
    expect(saved.configured).toBe(true);
    expect(JSON.stringify(saved)).not.toContain("stage3b-secret-key");
    expect(videoProviderStatus(dir, {}).api_key_set).toBe(true);
    expect(statSync(resolve(dir, "video-provider.secrets")).mode & 0o777).toBe(0o600);
    const dump = JSON.stringify(app.raw.query("SELECT * FROM settings").all());
    expect(dump).not.toContain("stage3b-secret-key");
  } finally { app.reader.raw.close(); app.raw.close(); }
});

test("conditioning uploads stay inside the project artifact directory", async () => {
  const dir = testDir("stage3b-conditioning-upload");
  const asset = await writeConditioningUpload(dir, "start.png", png1x1);
  expect(asset.rel_path).toBe("start.png");
  expect(asset.width).toBe(1);
  expect(readFileSync(resolve(dir, "start.png")).length).toBe(asset.bytes);
  await expect(writeConditioningUpload(dir, "../secret.png", png1x1)).rejects.toThrow();
});

test("frontend video settings use apiFetch and never persist keys in web storage", () => {
  const panel = readFileSync(resolve(root, "client/src/VideoProviderSettings.tsx"), "utf8");
  expect(panel).toContain("apiFetch");
  expect(panel).not.toContain("localStorage");
  expect(panel).not.toContain("sessionStorage");
  expect(readFileSync(resolve(root, "client/src/control-auth.ts"), "utf8")).not.toContain("window.fetch");
});
