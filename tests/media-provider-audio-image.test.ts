import { expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import { createApplication } from "../runtime/application";
import { secretsFilePath } from "../runtime/secrets-store";
import {
  mediaProviderConfigPath,
  readExternalVideoSettings,
  saveExternalVideoSettings,
} from "../runtime/media-provider-config";
import {
  readExternalAudioSettings,
  readExternalImageSettings,
  saveExternalAudioSettings,
  saveExternalImageSettings,
} from "../runtime/sync-media-config";
import {
  generateExternalAudio,
  generateExternalImage,
  resetSyncMediaGuards,
} from "../runtime/media-generate";
import { assertSafeAudioBytes, assertSafeImageBytes } from "../runtime/media-magic";
import { validateExternalProviderUrl } from "../runtime/media-provider-config";
import { audioProviderStatus, imageProviderStatus } from "../runtime/sync-provider-status";

const root = resolve(import.meta.dir, "..");
const publicLookup = async () => ["1.1.1.1"];
const png1x1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function jpeg1x1(): Buffer {
  // Minimal JPEG with SOF0 declaring 1x1.
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9,
  ]);
}

function wavBytes(): Buffer {
  const buf = Buffer.alloc(44);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(8000, 24);
  buf.writeUInt32LE(8000, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(0, 40);
  return buf;
}

function mp3Bytes(): Buffer {
  return Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff, 0xfb, 0x90, 0x00]);
}

function configureAudio(dir: string, overrides: Record<string, unknown> = {}) {
  return saveExternalAudioSettings(dir, {
    enabled: true,
    preset: "openai-compatible",
    base_url: "https://api.openai.com/v1",
    model: "tts-1",
    api_key: "sk-tts-secret-123456",
    ...overrides,
  }, {}, {});
}

function configureImage(dir: string, overrides: Record<string, unknown> = {}) {
  return saveExternalImageSettings(dir, {
    enabled: true,
    preset: "openai-compatible",
    base_url: "https://api.openai.com/v1",
    model: "dall-e-3",
    api_key: "sk-image-secret-123456",
    ...overrides,
  }, {}, {});
}

test("audio and image default to disabled and video settings stay backward compatible", () => {
  const dir = testDir("media-sync-defaults");
  expect(readExternalAudioSettings(dir)).toMatchObject({ enabled: false, preset: "disabled" });
  expect(readExternalImageSettings(dir)).toMatchObject({ enabled: false, preset: "disabled" });
  expect(readExternalVideoSettings(dir)).toMatchObject({ enabled: false, preset: "disabled" });

  saveExternalVideoSettings(dir, {
    enabled: true,
    preset: "openai-compatible",
    base_url: "https://api.openai.com/v1",
    model: "sora-2",
  }, {}, {});
  configureAudio(dir);
  configureImage(dir);

  const raw = JSON.parse(readFileSync(mediaProviderConfigPath(dir), "utf8")) as Record<string, unknown>;
  expect(raw["preset"]).toBe("openai-compatible");
  expect(raw["model"]).toBe("sora-2");
  expect((raw["audio"] as { preset: string }).preset).toBe("openai-compatible");
  expect((raw["image"] as { preset: string }).preset).toBe("openai-compatible");
  expect(JSON.stringify(raw)).not.toContain("sk-tts-secret");
  expect(JSON.stringify(raw)).not.toContain("sk-image-secret");

  saveExternalVideoSettings(dir, { daily_budget_usd: 12 }, {}, {});
  expect(readExternalAudioSettings(dir).model).toBe("tts-1");
  expect(readExternalImageSettings(dir).model).toBe("dall-e-3");
  expect(readExternalVideoSettings(dir).daily_budget_usd).toBe(12);
});

test("audio and image secrets stay in 0o600 files and never leak through views or SQLite", async () => {
  const dir = testDir("media-sync-secrets");
  const audioSecret = "sk-tts-never-echo-99990000";
  const imageSecret = "sk-img-never-echo-88880000";
  const audio = saveExternalAudioSettings(dir, {
    enabled: true,
    preset: "openai-compatible",
    base_url: "https://api.openai.com/v1",
    model: "tts-1",
    api_key: audioSecret,
  }, {}, {});
  const image = saveExternalImageSettings(dir, {
    enabled: true,
    preset: "openai-compatible",
    base_url: "https://api.openai.com/v1",
    model: "dall-e-3",
    api_key: imageSecret,
  }, {}, {});
  expect(JSON.stringify(audio)).not.toContain(audioSecret);
  expect(JSON.stringify(image)).not.toContain(imageSecret);
  expect(audio.api_key_masked).toBe("sk-••••0000");
  expect(image.has_api_key).toBe(true);
  if (process.platform !== "win32") {
    expect(statSync(secretsFilePath(dir)).mode & 0o777).toBe(0o600);
    expect(statSync(resolve(dir, "audio-provider.secrets")).mode & 0o777).toBe(0o600);
    expect(statSync(resolve(dir, "image-provider.secrets")).mode & 0o777).toBe(0o600);
  }
  expect(readFileSync(mediaProviderConfigPath(dir), "utf8")).not.toContain(audioSecret);
  expect(JSON.stringify(audioProviderStatus(dir, {}))).not.toContain(audioSecret);
  expect(JSON.stringify(imageProviderStatus(dir, {}))).not.toContain(imageSecret);

  const envView = audioProviderStatus(dir, { FORMA_TTS_API_KEY: "sk-env-tts-override-7777" });
  expect(envView.api_key_source).toBe("env");
  expect(JSON.stringify(envView)).not.toContain("sk-env-tts-override-7777");

  const app = await createApplication(root, dir);
  try {
    const saved = await app.call("updateExternalAudioSettings", { api_key: audioSecret });
    expect(JSON.stringify(saved.data)).not.toContain(audioSecret);
    const exported = await app.call("exportAll", { include_logs: true });
    expect((exported.data as { json: string }).json).not.toContain(audioSecret);
    expect(readFileSync(app.databasePath, "utf8")).not.toContain(audioSecret);
  } finally {
    app.raw.close();
  }
});

test("SSRF guard blocks unsafe audio and image endpoints and download redirects", async () => {
  for (const url of [
    "http://api.openai.com/v1",
    "https://127.0.0.1/v1",
    "https://169.254.169.254/latest/meta-data/",
    "https://10.0.0.8/v1",
    "https://192.168.1.10/v1",
    "https://[::1]/v1",
  ]) {
    expect(() => validateExternalProviderUrl(url)).toThrow();
    expect(() => saveExternalAudioSettings(testDir("audio-ssrf"), {
      enabled: true, preset: "custom-http", base_url: url, model: "tts-1",
    }, {}, {})).toThrow();
    expect(() => saveExternalImageSettings(testDir("image-ssrf"), {
      enabled: true, preset: "custom-http", base_url: url, model: "dall-e-3",
    }, {}, {})).toThrow();
  }

  resetSyncMediaGuards();
  const dir = testDir("image-ssrf-download");
  configureImage(dir, { response_format: "url" });
  await expect(generateExternalImage(dir, {
    idempotency_key: "img-ssrf",
    prompt: "一只猫",
    response_format: "url",
  }, {
    env: {},
    lookup: publicLookup,
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.endsWith("/images/generations")) {
        return new Response(JSON.stringify({ data: [{ url: "https://cdn.example.com/out.png" }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(null, { status: 302, headers: { location: "https://169.254.169.254/latest/meta-data/" } });
    },
  })).rejects.toThrow(/受限网络/);
});

test("magic-byte validation accepts PNG/JPEG/WebP and WAV/MP3/OGG/FLAC and rejects spoofed payloads", () => {
  expect(assertSafeImageBytes(png1x1).format).toBe("png");
  expect(assertSafeImageBytes(jpeg1x1()).format).toBe("jpeg");
  const webp = Buffer.alloc(30);
  webp.write("RIFF", 0);
  webp.writeUInt32LE(22, 4);
  webp.write("WEBP", 8);
  webp.write("VP8X", 12);
  webp.writeUIntLE(0, 24, 3);
  webp.writeUIntLE(0, 27, 3);
  expect(assertSafeImageBytes(webp).format).toBe("webp");

  expect(assertSafeAudioBytes(wavBytes()).format).toBe("wav");
  expect(assertSafeAudioBytes(mp3Bytes()).format).toBe("mp3");
  expect(assertSafeAudioBytes(Buffer.from("OggS........")).format).toBe("ogg");
  expect(assertSafeAudioBytes(Buffer.from("fLaC........")).format).toBe("flac");

  expect(() => assertSafeImageBytes(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toThrow();
  expect(() => assertSafeImageBytes(Buffer.from("<!DOCTYPE html><html></html>"))).toThrow();
  expect(() => assertSafeImageBytes(Buffer.from("not-an-image"))).toThrow();
  expect(() => assertSafeAudioBytes(Buffer.from("<html>nope</html>"))).toThrow();
  expect(() => assertSafeAudioBytes(Buffer.from("MZ executable"))).toThrow();
  expect(() => assertSafeImageBytes(Buffer.concat([png1x1, Buffer.alloc(21 * 1024 * 1024)]))).toThrow(/大小上限/);
  expect(() => assertSafeAudioBytes(Buffer.concat([wavBytes(), Buffer.alloc(26 * 1024 * 1024)]))).toThrow(/大小上限/);

  const huge = Buffer.from(png1x1);
  huge.writeUInt32BE(5000, 16);
  huge.writeUInt32BE(5000, 20);
  expect(() => assertSafeImageBytes(huge)).toThrow(/4096/);
});

test("sha256 cache hit skips a second outbound TTS or image call", async () => {
  resetSyncMediaGuards();
  const dir = testDir("media-sync-cache");
  configureAudio(dir);
  configureImage(dir);
  let audioCalls = 0;
  let imageCalls = 0;
  const fetchImpl = async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith("/audio/speech")) {
      audioCalls += 1;
      return new Response(mp3Bytes(), { status: 200, headers: { "content-type": "audio/mpeg" } });
    }
    if (url.endsWith("/images/generations")) {
      imageCalls += 1;
      return new Response(JSON.stringify({ data: [{ b64_json: png1x1.toString("base64") }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("missing", { status: 404 });
  };

  const firstAudio = await generateExternalAudio(dir, { idempotency_key: "a1", input: "你好，世界" }, { env: {}, lookup: publicLookup, fetchImpl });
  const secondAudio = await generateExternalAudio(dir, { idempotency_key: "a2", input: "你好，世界" }, { env: {}, lookup: publicLookup, fetchImpl });
  expect(firstAudio.cache_hit).toBe(false);
  expect(secondAudio.cache_hit).toBe(true);
  expect(audioCalls).toBe(1);
  expect(existsSync(firstAudio.path)).toBe(true);

  const firstImage = await generateExternalImage(dir, { idempotency_key: "i1", prompt: "红苹果" }, { env: {}, lookup: publicLookup, fetchImpl });
  const secondImage = await generateExternalImage(dir, { idempotency_key: "i2", prompt: "红苹果" }, { env: {}, lookup: publicLookup, fetchImpl });
  expect(firstImage.cache_hit).toBe(false);
  expect(secondImage.cache_hit).toBe(true);
  expect(imageCalls).toBe(1);
  expect(firstImage.width).toBe(1);
});

test("budget, concurrency, disabled default, and contains_local_only block outbound generation", async () => {
  resetSyncMediaGuards();
  const disabledDir = testDir("media-sync-disabled");
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response(mp3Bytes(), { status: 200, headers: { "content-type": "audio/mpeg" } });
  };
  await expect(generateExternalAudio(disabledDir, { idempotency_key: "x", input: "hi" }, { env: {}, fetchImpl, lookup: publicLookup }))
    .rejects.toThrow();
  expect(calls).toBe(0);

  const dir = testDir("media-sync-budget");
  configureAudio(dir, { daily_request_budget: 1, session_request_budget: 5, max_concurrency: 1 });
  await generateExternalAudio(dir, { idempotency_key: "b1", input: "第一句" }, { env: {}, fetchImpl, lookup: publicLookup });
  await expect(generateExternalAudio(dir, { idempotency_key: "b2", input: "第二句" }, { env: {}, fetchImpl, lookup: publicLookup }))
    .rejects.toThrow(/每日请求上限/);

  resetSyncMediaGuards();
  const localDir = testDir("media-sync-local-only");
  configureImage(localDir);
  await expect(generateExternalImage(localDir, {
    idempotency_key: "loc",
    prompt: "本地限定画面",
    contains_local_only: true,
  }, { env: {}, lookup: publicLookup, fetchImpl: async () => new Response("{}", { status: 200 }) }))
    .rejects.toThrow(/本地限定/);
});

test("concurrency cap and log redaction stop overlapping calls and hide API keys", async () => {
  resetSyncMediaGuards();
  const dir = testDir("media-sync-concurrency");
  const secret = "sk-tts-redact-me-55556666";
  configureAudio(dir, { api_key: secret, max_concurrency: 1, daily_request_budget: 10, session_request_budget: 10 });
  let release!: () => void;
  const gate = new Promise<void>((resolveGate) => { release = resolveGate; });
  let started = 0;
  const hangingFetch = async () => {
    started += 1;
    await gate;
    return new Response(mp3Bytes(), { status: 200, headers: { "content-type": "audio/mpeg" } });
  };
  const first = generateExternalAudio(dir, { idempotency_key: "c1", input: "并发一" }, { env: {}, lookup: publicLookup, fetchImpl: hangingFetch });
  while (started < 1) await Bun.sleep(5);
  await expect(generateExternalAudio(dir, { idempotency_key: "c2", input: "并发二" }, { env: {}, lookup: publicLookup, fetchImpl: hangingFetch }))
    .rejects.toThrow(/并发/);
  release();
  await first;

  resetSyncMediaGuards();
  const leakDir = testDir("media-sync-redact");
  configureAudio(leakDir, { api_key: secret });
  await expect(generateExternalAudio(leakDir, { idempotency_key: "leak", input: "泄露测试" }, {
    env: {},
    lookup: publicLookup,
    fetchImpl: async () => new Response(`upstream rejected Authorization Bearer ${secret}`, { status: 500 }),
  })).rejects.toThrow(/\[redacted\]/);
  try {
    await generateExternalAudio(leakDir, { idempotency_key: "leak-2", input: "泄露测试2" }, {
      env: {},
      lookup: publicLookup,
      fetchImpl: async () => new Response(`upstream rejected Authorization Bearer ${secret}`, { status: 500 }),
    });
  } catch (err) {
    expect(String(err)).not.toContain(secret);
  }
});

test("frontend media settings never persist keys in web storage", async () => {
  const panel = readFileSync(resolve(root, "client/src/VideoProviderSettings.tsx"), "utf8");
  expect(panel).toContain("apiFetch");
  expect(panel).toContain("配音");
  expect(panel).toContain("图片");
  expect(panel).not.toContain("localStorage");
  expect(panel).not.toContain("sessionStorage");
});
