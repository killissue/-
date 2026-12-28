import { expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import { createApplication } from "../runtime/application";
import { secretsFilePath } from "../runtime/secrets-store";
import {
  mediaProviderConfigPath,
  readExternalVideoSettingsView,
  saveExternalVideoSettings,
  validateExternalProviderUrl,
} from "../runtime/media-provider-config";
import { createHttpMediaProviderAdapter } from "../runtime/media-provider-adapter";

const root = resolve(import.meta.dir, "..");

test("secrets.json enforces 0600 permissions, env takes precedence, and GET never leaks plaintext API key", () => {
  const dir = testDir("media-provider-secrets");
  const rawSecret = "sk-forma-super-secret-9876543210";

  const saved = saveExternalVideoSettings(dir, {
    enabled: true,
    preset: "openai-compatible",
    base_url: "https://api.openai.com/v1",
    model: "sora-2",
    api_key: rawSecret,
  }, {}, {});

  expect(saved.has_api_key).toBe(true);
  expect(saved.api_key_source).toBe("secrets-file");
  expect(saved.api_key_masked).toBe("sk-••••3210");
  expect(JSON.stringify(saved)).not.toContain(rawSecret);

  // secrets.json must have 0600 permissions on POSIX
  const secretFile = secretsFilePath(dir);
  expect(existsSync(secretFile)).toBe(true);
  if (process.platform !== "win32") {
    const mode = statSync(secretFile).mode & 0o777;
    expect(mode).toBe(0o600);
  }

  // media-provider.json must NOT contain plaintext secret
  const configRaw = readFileSync(mediaProviderConfigPath(dir), "utf8");
  expect(configRaw).not.toContain(rawSecret);

  // Updating other fields without api_key preserves existing key
  const updated = saveExternalVideoSettings(dir, { daily_budget_usd: 25 }, {}, {});
  expect(updated.has_api_key).toBe(true);
  expect(updated.api_key_source).toBe("secrets-file");
  expect(updated.daily_budget_usd).toBe(25);

  // Env takes precedence over secrets.json
  const envView = readExternalVideoSettingsView(dir, {}, { FORMA_VIDEO_API_KEY: "sk-env-override-9999" });
  expect(envView.has_api_key).toBe(true);
  expect(envView.api_key_source).toBe("env");
  expect(envView.api_key_masked).toBe("sk-••••9999");
  expect(JSON.stringify(envView)).not.toContain("sk-env-override-9999");

  // clear_api_key removes local secret
  const cleared = saveExternalVideoSettings(dir, { clear_api_key: true }, {}, {});
  expect(cleared.has_api_key).toBe(false);
  expect(cleared.api_key_source).toBe("none");
  expect(cleared.api_key_masked).toBeNull();
});

test("SSRF guard blocks HTTP, localhost, internal domains, private/loopback/metadata IPv4 and IPv6, and unsafe redirects", async () => {
  const blockedUrls = [
    "http://api.openai.com/v1",
    "file:///etc/passwd",
    "https://user:pass@api.openai.com/v1",
    "https://localhost/v1",
    "https://sub.localhost/v1",
    "https://service.local/v1",
    "https://metadata.google.internal/computeMetadata/v1",
    "https://127.0.0.1/v1",
    "https://127.255.0.1/v1",
    "https://10.0.0.1/v1",
    "https://172.16.0.1/v1",
    "https://172.31.255.254/v1",
    "https://192.168.1.10/v1",
    "https://169.254.169.254/latest/meta-data/",
    "https://0.0.0.0/v1",
    "https://100.64.0.1/v1",
    "https://[::1]/v1",
    "https://[fc00::1]/v1",
    "https://[fd12:3456::1]/v1",
    "https://[fe80::1]/v1",
    "https://[::ffff:127.0.0.1]/v1",
    "https://[::ffff:169.254.169.254]/v1",
    "https://2130706433/v1",
    "https://intranet/v1",
  ];
  for (const url of blockedUrls) {
    expect(() => validateExternalProviderUrl(url)).toThrow();
  }

  // Public HTTPS URLs pass
  expect(validateExternalProviderUrl("https://api.openai.com/v1").hostname).toBe("api.openai.com");
  expect(validateExternalProviderUrl("https://api.klingai.com/v1").hostname).toBe("api.klingai.com");

  // Download redirect to internal metadata IP must be blocked
  const dir = testDir("media-provider-ssrf-redirect");
  const adapter = createHttpMediaProviderAdapter({
    settings: {
      enabled: true,
      preset: "openai-compatible",
      base_url: "https://api.openai.com/v1",
      model: "sora-2",
      default_mode: "i2v",
      timeout_sec: 30,
      max_concurrency: 2,
      daily_budget_usd: 10,
      estimated_cost_per_clip_usd: 0.5,
      prefer_route_auto: true,
    },
    apiKey: "sk-test-12345678",
    lookup: async () => ["1.1.1.1"],
    fetchImpl: async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://169.254.169.254/latest/meta-data/" },
      }),
  });
  await expect(
    adapter.download("https://cdn.example.com/clip.mp4", resolve(dir, "out.mp4")),
  ).rejects.toThrow(/受限网络/);
});

test("exportAll and SQLite database never contain plaintext external video API key", async () => {
  const dir = testDir("media-provider-export-isolation");
  const app = await createApplication(root, dir);
  const secret = "sk-never-in-sqlite-or-backup-77778888";
  try {
    const res = await app.call("updateExternalVideoSettings", {
      enabled: true,
      preset: "openai-compatible",
      base_url: "https://api.openai.com/v1",
      model: "sora-2",
      api_key: secret,
    });
    expect(JSON.stringify(res.data)).not.toContain(secret);

    const got = await app.call("getExternalVideoSettings", {});
    expect(JSON.stringify(got.data)).not.toContain(secret);

    const exported = await app.call("exportAll", { include_logs: true });
    const json = (exported.data as { json: string }).json;
    expect(json).not.toContain(secret);

    // Verify SQLite op_logs and settings tables do not contain the secret
    const logs = app.raw.query("SELECT detail FROM op_logs").all() as { detail: string | null }[];
    expect(JSON.stringify(logs)).not.toContain(secret);
    const dbBytes = readFileSync(app.databasePath, "utf8");
    expect(dbBytes).not.toContain(secret);
  } finally {
    app.raw.close();
  }
});

test("fused SSRF keeps DNS resolution checks and re-validates every redirect hop", async () => {
  const { assertExternalVideoResolved, fetchExternalVideoWithSafeRedirects } = await import("../runtime/media-ssrf");
  const { chmodSync, writeFileSync } = await import("node:fs");
  const { readVideoSecrets, writeVideoSecrets } = await import("../runtime/media-secrets");

  // Extra Stage B ranges are enforced on literal hosts and on DNS answers.
  for (const url of ["https://192.0.2.10/v1", "https://224.0.0.1/v1", "https://239.1.1.1/v1", "https://[fe90::1]/v1", "https://[::ffff:7f00:1]/v1", "https://2130706433/v1"]) {
    expect(() => validateExternalProviderUrl(url)).toThrow();
  }
  await expect(assertExternalVideoResolved("https://rebind.example.com/v1", async () => ["10.0.0.5"])).rejects.toThrow("受限网络");
  await expect(assertExternalVideoResolved("https://bench.example.com/v1", async () => ["198.18.0.9"])).rejects.toThrow("受限网络");
  expect((await assertExternalVideoResolved("https://ok.example.com/v1", async () => ["1.1.1.1"])).hostname).toBe("ok.example.com");

  // Redirect hop whose hostname resolves to a private address is blocked even though the name looks public.
  const toRebind = async () => new Response(null, { status: 302, headers: { location: "https://cdn-rebind.example.com/x.mp4" } });
  await expect(fetchExternalVideoWithSafeRedirects(toRebind, "https://cdn.example.com/a.mp4", {}, {
    lookup: async (host) => host === "cdn-rebind.example.com" ? ["192.168.0.10"] : ["1.1.1.1"],
  })).rejects.toThrow("受限网络");

  // More than 3 redirects is refused.
  let hops = 0;
  const loop = async () => new Response(null, { status: 302, headers: { location: `https://cdn.example.com/hop-${++hops}` } });
  await expect(fetchExternalVideoWithSafeRedirects(loop, "https://cdn.example.com/a.mp4", {}, { lookup: async () => ["1.1.1.1"] }))
    .rejects.toThrow("重定向次数超过上限");
  expect(hops).toBe(4);

  // Remote 0o600 read rule still applies to the Stage 3A secrets file.
  const dir = testDir("fused-secrets-mode");
  writeVideoSecrets(dir, { api_key: "mode-secret", base_url: "https://video.example.test/v1" });
  if (process.platform !== "win32") {
    chmodSync(resolve(dir, "video-provider.secrets"), 0o644);
    expect(() => readVideoSecrets(dir, {})).toThrow("0o600");
    expect(() => readExternalVideoSettingsView(dir, {}, {})).toThrow("0o600");
    chmodSync(resolve(dir, "video-provider.secrets"), 0o600);
  }
  expect(readVideoSecrets(dir, {}).api_key).toBe("mode-secret");
  writeFileSync(resolve(dir, "unused"), "");
});

test("remote Stage 3B credentials and Stage B settings resolve to one redacted view", async () => {
  const { writeVideoSecrets } = await import("../runtime/media-secrets");
  const { videoProviderStatus, saveVideoProviderSecrets } = await import("../runtime/video-provider-status");
  const dir = testDir("fused-unified-view");
  writeVideoSecrets(dir, { api_key: "remote-stage3b-key-5555", base_url: "https://video.example.test/v1" });
  const status = videoProviderStatus(dir, {});
  const view = readExternalVideoSettingsView(dir, {}, {});
  expect(status.configured).toBe(true);
  expect(status.preset).toBe("custom-http");
  expect(status.readiness).toBe("ready");
  expect(status.readiness).toBe(view.readiness);
  expect(status.masked_api_key).toBe(view.api_key_masked);
  expect(status.max_concurrency).toBe(2);
  expect(JSON.stringify(status)).not.toContain("remote-stage3b-key-5555");

  const saved = saveVideoProviderSecrets(dir, { enabled: true, preset: "kling", daily_budget_usd: 3, max_concurrency: 4 });
  expect(saved.preset).toBe("kling");
  expect(saved.base_url).toBe("https://api.klingai.com/v1");
  expect(saved.daily_budget_usd).toBe(3);
  expect(saved.max_concurrency).toBe(4);
  expect(saved.has_api_key).toBe(true);
  const cleared = saveVideoProviderSecrets(dir, { clear_api_key: true });
  expect(cleared.has_api_key).toBe(false);
  expect(cleared.api_key_set).toBe(false);
});
