import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import {
  AUDIO_PROVIDER_PRESETS,
  IMAGE_PROVIDER_PRESETS,
  externalAudioGenerateRequestSchema,
  externalImageGenerateRequestSchema,
  type ExternalAudioGenerateRequest,
  type ExternalImageGenerateRequest,
  type ExternalMediaGenerateResult,
  type ExternalSyncProbeResult,
} from "../shared/media-provider";
import { validateExternalProviderUrl } from "./media-provider-config";
import {
  readExternalAudioSettingsView,
  readExternalImageSettingsView,
  resolveAudioCredentials,
  resolveImageCredentials,
} from "./sync-media-config";
import { AUDIO_MAX_BYTES, IMAGE_MAX_BYTES, assertSafeAudioBytes, assertSafeImageBytes } from "./media-magic";
import { redactSecrets } from "./media-secrets";
import {
  fetchExternalVideoWithSafeRedirects,
  type MediaLookup,
} from "./media-ssrf";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface SyncGenerateOptions {
  fetchImpl?: FetchLike;
  env?: Record<string, string | undefined>;
  lookup?: MediaLookup;
  now?: () => Date;
  deliverablesDir?: string;
}

const CACHE_DIR = "media-cache";
const STATS_FILE = "media-generate-stats.json";
const DEFAULT_MAX_REDIRECTS = 3;

type StatsEnvelope = {
  day: string;
  audio_daily: number;
  image_daily: number;
};

const sessionCounts = new Map<string, { audio: number; image: number }>();
const activeCounts = new Map<string, { audio: number; image: number }>();

export function resetSyncMediaGuards(): void {
  sessionCounts.clear();
  activeCounts.clear();
}

function shanghaiDayKey(date: Date): string {
  const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

function statsPath(dataDir: string) {
  return resolve(dataDir, STATS_FILE);
}

function readStats(dataDir: string, now: Date): StatsEnvelope {
  const day = shanghaiDayKey(now);
  const file = statsPath(dataDir);
  if (!existsSync(file)) return { day, audio_daily: 0, image_daily: 0 };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<StatsEnvelope>;
    if (raw.day !== day) return { day, audio_daily: 0, image_daily: 0 };
    return {
      day,
      audio_daily: Number(raw.audio_daily) || 0,
      image_daily: Number(raw.image_daily) || 0,
    };
  } catch {
    return { day, audio_daily: 0, image_daily: 0 };
  }
}

function writeStats(dataDir: string, stats: StatsEnvelope) {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(statsPath(dataDir), JSON.stringify(stats, null, 2) + "\n", "utf8");
}

function sessionOf(dataDir: string) {
  const key = resolve(dataDir);
  const current = sessionCounts.get(key) ?? { audio: 0, image: 0 };
  sessionCounts.set(key, current);
  return current;
}

function activeOf(dataDir: string) {
  const key = resolve(dataDir);
  const current = activeCounts.get(key) ?? { audio: 0, image: 0 };
  activeCounts.set(key, current);
  return current;
}

export function getSyncMediaRuntimeStats(dataDir: string, modality: "audio" | "image", now: Date = new Date()) {
  const stats = readStats(dataDir, now);
  const session = sessionOf(dataDir);
  const active = activeOf(dataDir);
  return {
    daily_requests: modality === "audio" ? stats.audio_daily : stats.image_daily,
    session_requests: modality === "audio" ? session.audio : session.image,
    active_jobs: modality === "audio" ? active.audio : active.image,
  };
}

export function mediaCacheKey(parts: Record<string, unknown>): string {
  const normalized = JSON.stringify(parts, Object.keys(parts).sort());
  return createHash("sha256").update(normalized).digest("hex");
}

function cacheFile(dataDir: string, sha256: string, ext: string) {
  return resolve(dataDir, CACHE_DIR, `${sha256}.${ext}`);
}

function joinEndpoint(baseUrl: string, path: string): string {
  const base = validateExternalProviderUrl(baseUrl).toString().replace(/\/+$/, "");
  const suffix = path.startsWith("/") ? path : `/${path}`;
  const full = `${base}${suffix}`;
  validateExternalProviderUrl(full);
  return full;
}

function sanitizeExtraHeaders(headers: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  for (const [key, value] of Object.entries(headers)) {
    if (!key.trim() || /^(authorization|cookie|set-cookie)$/i.test(key.trim())) continue;
    out[key.trim()] = value;
  }
  return out;
}

function assertLocalOnlyUnlocked(containsLocalOnly: boolean | undefined, allow: boolean | undefined) {
  if (containsLocalOnly && allow !== true) {
    throw new Error("本地限定素材默认禁止外传，请先解锁或导出纯粘土几何");
  }
}

function resolveSafeOutputPath(dataDir: string, cachePath: string, outputDir: string | undefined, deliverablesDir?: string) {
  if (!outputDir?.trim()) return cachePath;
  const root = resolve(deliverablesDir ?? dataDir);
  const target = isAbsolute(outputDir) ? resolve(outputDir) : resolve(root, outputDir);
  const rel = relative(root, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error("输出路径必须落在交付目录内");
  }
  return target;
}

async function readBoundedBody(response: Response, maxBytes: number, label: string): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error(`${label}超过大小上限（${declared} > ${maxBytes} 字节）`);
    }
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (response.body) {
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* ignore */ }
        throw new Error(`${label}超过大小上限（${maxBytes} 字节）`);
      }
      chunks.push(value);
    }
  } else {
    const buf = new Uint8Array(await response.arrayBuffer());
    total = buf.byteLength;
    if (total > maxBytes) throw new Error(`${label}超过大小上限（${maxBytes} 字节）`);
    chunks.push(buf);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function writeAtomic(path: string, bytes: Uint8Array) {
  const dir = dirname(path);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const tmp = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  writeFileSync(tmp, bytes);
  renameSync(tmp, path);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
}

async function downloadValidated(
  url: string,
  fetchImpl: FetchLike,
  lookup: MediaLookup | undefined,
  timeoutMs: number,
  maxBytes: number,
  label: string,
): Promise<Uint8Array> {
  const safeUrl = validateExternalProviderUrl(url).toString();
  const res = await fetchExternalVideoWithSafeRedirects(
    fetchImpl,
    safeUrl,
    { method: "GET", signal: AbortSignal.timeout(timeoutMs) },
    { maxRedirects: DEFAULT_MAX_REDIRECTS, lookup },
  );
  if (!res.ok) throw new Error(`下载${label}失败（HTTP ${res.status}）`);
  return readBoundedBody(res, maxBytes, label);
}

function enforceBudgets(
  dataDir: string,
  modality: "audio" | "image",
  settings: { max_concurrency: number; daily_request_budget: number; session_request_budget: number },
  now: Date,
) {
  const stats = getSyncMediaRuntimeStats(dataDir, modality, now);
  const noun = modality === "audio" ? "配音" : "图片";
  if (stats.active_jobs >= settings.max_concurrency) {
    throw new Error(`外部${noun}并发任务已达上限（${stats.active_jobs}/${settings.max_concurrency}），请等待现有任务完成`);
  }
  if (settings.daily_request_budget <= 0) {
    throw new Error(`外部${noun}每日请求上限为 0，已禁止自动提交任务`);
  }
  if (stats.daily_requests >= settings.daily_request_budget) {
    throw new Error(`超出外部${noun}每日请求上限（今日已计 ${stats.daily_requests} / ${settings.daily_request_budget}）`);
  }
  if (settings.session_request_budget <= 0) {
    throw new Error(`外部${noun}本会话请求上限为 0，已禁止自动提交任务`);
  }
  if (stats.session_requests >= settings.session_request_budget) {
    throw new Error(`超出外部${noun}本会话请求上限（本会话已计 ${stats.session_requests} / ${settings.session_request_budget}）`);
  }
}

function bumpBudgets(dataDir: string, modality: "audio" | "image", now: Date) {
  const stats = readStats(dataDir, now);
  if (modality === "audio") stats.audio_daily += 1;
  else stats.image_daily += 1;
  writeStats(dataDir, stats);
  const session = sessionOf(dataDir);
  if (modality === "audio") session.audio += 1;
  else session.image += 1;
}

function cachedResult(
  path: string,
  sha256: string,
  modality: "audio" | "image",
): ExternalMediaGenerateResult | null {
  if (!existsSync(path)) return null;
  const bytes = readFileSync(path);
  if (modality === "image") {
    const probed = assertSafeImageBytes(bytes);
    return {
      cache_hit: true,
      sha256,
      path,
      bytes: bytes.byteLength,
      mime: probed.mime,
      format: probed.format,
      width: probed.width,
      height: probed.height,
    };
  }
  const probed = assertSafeAudioBytes(bytes);
  return {
    cache_hit: true,
    sha256,
    path,
    bytes: bytes.byteLength,
    mime: probed.mime,
    format: probed.format,
  };
}

export async function probeExternalAudioProvider(
  dataDir: string,
  options: SyncGenerateOptions = {},
): Promise<ExternalSyncProbeResult> {
  return probeSyncProvider(dataDir, "audio", options);
}

export async function probeExternalImageProvider(
  dataDir: string,
  options: SyncGenerateOptions = {},
): Promise<ExternalSyncProbeResult> {
  return probeSyncProvider(dataDir, "image", options);
}

async function probeSyncProvider(
  dataDir: string,
  modality: "audio" | "image",
  options: SyncGenerateOptions,
): Promise<ExternalSyncProbeResult> {
  const env = options.env ?? process.env;
  const creds = modality === "audio" ? resolveAudioCredentials(dataDir, env) : resolveImageCredentials(dataDir, env);
  const view = modality === "audio"
    ? readExternalAudioSettingsView(dataDir, getSyncMediaRuntimeStats(dataDir, "audio"), env)
    : readExternalImageSettingsView(dataDir, getSyncMediaRuntimeStats(dataDir, "image"), env);
  if (view.readiness !== "ready" || !creds.api_key) {
    return { ok: false, status: view.readiness, latency_ms: 0, detail: view.readiness_detail };
  }
  const preset = modality === "audio"
    ? AUDIO_PROVIDER_PRESETS[creds.settings.preset]
    : IMAGE_PROVIDER_PRESETS[creds.settings.preset];
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const start = Date.now();
  let endpoint = "";
  try {
    endpoint = joinEndpoint(creds.base_url, preset.probe_path);
    const res = await fetchExternalVideoWithSafeRedirects(
      fetchImpl,
      endpoint,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${creds.api_key}`,
          Accept: "application/json",
          ...sanitizeExtraHeaders(creds.settings.extra_headers),
        },
        signal: AbortSignal.timeout(Math.min(creds.settings.timeout_sec * 1000, 15_000)),
      },
      { maxRedirects: DEFAULT_MAX_REDIRECTS, lookup: options.lookup },
    );
    const latency_ms = Math.max(0, Date.now() - start);
    if (res.ok) {
      return { ok: true, status: "ready", latency_ms, http_status: res.status, detail: `连接成功（HTTP ${res.status}，${latency_ms}ms）`, endpoint };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: "degraded", latency_ms, http_status: res.status, detail: `鉴权失败（HTTP ${res.status}），请检查 API Key`, endpoint };
    }
    return { ok: false, status: "degraded", latency_ms, http_status: res.status, detail: `端点返回异常状态（HTTP ${res.status}）`, endpoint };
  } catch (err) {
    const message = redactSecrets(err instanceof Error ? err.message : "连接探测失败", [creds.api_key]);
    return { ok: false, status: "degraded", latency_ms: Math.max(0, Date.now() - start), detail: message, endpoint: endpoint || undefined };
  }
}

export async function generateExternalAudio(
  dataDir: string,
  rawReq: ExternalAudioGenerateRequest,
  options: SyncGenerateOptions = {},
): Promise<ExternalMediaGenerateResult> {
  const req = externalAudioGenerateRequestSchema.parse(rawReq);
  assertLocalOnlyUnlocked(req.contains_local_only, req.allow_local_only_upload);
  const env = options.env ?? process.env;
  const now = (options.now ?? (() => new Date()))();
  const creds = resolveAudioCredentials(dataDir, env);
  const settings = creds.settings;
  const view = readExternalAudioSettingsView(dataDir, getSyncMediaRuntimeStats(dataDir, "audio", now), env);
  if (view.readiness !== "ready" || !creds.api_key) throw new Error(view.readiness_detail);

  const model = req.model?.trim() || settings.model;
  const voice = req.voice?.trim() || settings.voice;
  const response_format = req.response_format ?? settings.response_format;
  const speed = req.speed ?? settings.speed;
  const sha256 = mediaCacheKey({
    modality: "audio",
    provider: settings.preset,
    base_url: creds.base_url,
    model,
    voice,
    response_format,
    speed,
    input: req.input,
  });
  const cachedPath = cacheFile(dataDir, sha256, response_format);
  if (!req.force_refresh) {
    const hit = cachedResult(cachedPath, sha256, "audio");
    if (hit) {
      const dest = resolveSafeOutputPath(dataDir, cachedPath, req.output_dir, options.deliverablesDir);
      if (dest !== cachedPath) writeAtomic(dest, readFileSync(cachedPath));
      return { ...hit, path: dest };
    }
  }

  enforceBudgets(dataDir, "audio", settings, now);
  const active = activeOf(dataDir);
  active.audio += 1;
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  try {
    const preset = AUDIO_PROVIDER_PRESETS[settings.preset];
    const path = settings.submit_path.trim() || preset.submit_path;
    const endpoint = joinEndpoint(creds.base_url, path);
    const res = await fetchExternalVideoWithSafeRedirects(
      fetchImpl,
      endpoint,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${creds.api_key}`,
          Accept: "application/json, audio/*, application/octet-stream",
          "Content-Type": "application/json",
          "Idempotency-Key": req.idempotency_key,
          ...sanitizeExtraHeaders(settings.extra_headers),
        },
        body: JSON.stringify({
          model,
          voice,
          input: req.input,
          response_format,
          speed,
        }),
        signal: AbortSignal.timeout(Math.max(5_000, settings.timeout_sec * 1000)),
      },
      { maxRedirects: DEFAULT_MAX_REDIRECTS, lookup: options.lookup },
    );
    const raw = await readBoundedBody(res, AUDIO_MAX_BYTES, "音频产物");
    if (!res.ok) {
      const text = Buffer.from(raw).toString("utf8").slice(0, 300);
      throw new Error(redactSecrets(`外部配音提交失败（HTTP ${res.status}）：${text}`, [creds.api_key]));
    }
    let audioBytes = raw;
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("application/json") || (raw[0] === 0x7b /* { */)) {
      const payload = JSON.parse(Buffer.from(raw).toString("utf8")) as unknown;
      const root = asRecord(payload);
      const url = firstString(root?.["url"], asRecord(root?.["data"])?.["url"]);
      const b64 = firstString(root?.["audio"], root?.["b64_json"], asRecord(root?.["data"])?.["b64_json"]);
      if (b64) audioBytes = Uint8Array.from(Buffer.from(b64, "base64"));
      else if (url) {
        audioBytes = await downloadValidated(url, fetchImpl, options.lookup, settings.timeout_sec * 1000, AUDIO_MAX_BYTES, "音频产物");
      } else {
        throw new Error("外部配音接口响应缺少音频数据");
      }
    }
    const probed = assertSafeAudioBytes(audioBytes);
    writeAtomic(cachedPath, audioBytes);
    bumpBudgets(dataDir, "audio", now);
    const dest = resolveSafeOutputPath(dataDir, cachedPath, req.output_dir, options.deliverablesDir);
    if (dest !== cachedPath) writeAtomic(dest, audioBytes);
    return {
      cache_hit: false,
      sha256,
      path: dest,
      bytes: audioBytes.byteLength,
      mime: probed.mime,
      format: probed.format,
    };
  } catch (err) {
    const message = redactSecrets(err instanceof Error ? err.message : String(err), [creds.api_key ?? ""]);
    throw new Error(message);
  } finally {
    active.audio = Math.max(0, active.audio - 1);
  }
}

export async function generateExternalImage(
  dataDir: string,
  rawReq: ExternalImageGenerateRequest,
  options: SyncGenerateOptions = {},
): Promise<ExternalMediaGenerateResult> {
  const req = externalImageGenerateRequestSchema.parse(rawReq);
  assertLocalOnlyUnlocked(req.contains_local_only, req.allow_local_only_upload);
  const env = options.env ?? process.env;
  const now = (options.now ?? (() => new Date()))();
  const creds = resolveImageCredentials(dataDir, env);
  const settings = creds.settings;
  const view = readExternalImageSettingsView(dataDir, getSyncMediaRuntimeStats(dataDir, "image", now), env);
  if (view.readiness !== "ready" || !creds.api_key) throw new Error(view.readiness_detail);

  const model = req.model?.trim() || settings.model;
  const size = req.size?.trim() || settings.size;
  const quality = req.quality ?? settings.quality;
  const response_format = req.response_format ?? settings.response_format;
  const sha256 = mediaCacheKey({
    modality: "image",
    provider: settings.preset,
    base_url: creds.base_url,
    model,
    size,
    quality,
    response_format,
    prompt: req.prompt,
  });

  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const tryCache = (ext: string) => {
    const path = cacheFile(dataDir, sha256, ext);
    return cachedResult(path, sha256, "image");
  };
  if (!req.force_refresh) {
    for (const ext of ["png", "jpg", "webp"]) {
      const hit = tryCache(ext);
      if (hit) {
        const dest = resolveSafeOutputPath(dataDir, hit.path, req.output_dir, options.deliverablesDir);
        if (dest !== hit.path) writeAtomic(dest, readFileSync(hit.path));
        return { ...hit, path: dest };
      }
    }
  }

  enforceBudgets(dataDir, "image", settings, now);
  const active = activeOf(dataDir);
  active.image += 1;
  try {
    const preset = IMAGE_PROVIDER_PRESETS[settings.preset];
    const path = settings.submit_path.trim() || preset.submit_path;
    const endpoint = joinEndpoint(creds.base_url, path);
    const res = await fetchExternalVideoWithSafeRedirects(
      fetchImpl,
      endpoint,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${creds.api_key}`,
          Accept: "application/json",
          "Content-Type": "application/json",
          "Idempotency-Key": req.idempotency_key,
          ...sanitizeExtraHeaders(settings.extra_headers),
        },
        body: JSON.stringify({
          model,
          prompt: req.prompt,
          size,
          quality,
          response_format,
          n: 1,
        }),
        signal: AbortSignal.timeout(Math.max(5_000, settings.timeout_sec * 1000)),
      },
      { maxRedirects: DEFAULT_MAX_REDIRECTS, lookup: options.lookup },
    );
    const raw = await readBoundedBody(res, IMAGE_MAX_BYTES + 1024 * 1024, "图片响应");
    const payloadText = Buffer.from(raw).toString("utf8");
    if (!res.ok) {
      throw new Error(redactSecrets(`外部图片提交失败（HTTP ${res.status}）：${payloadText.slice(0, 300)}`, [creds.api_key]));
    }
    let payload: unknown;
    try { payload = JSON.parse(payloadText); }
    catch { throw new Error("外部图片接口响应不是 JSON"); }
    const root = asRecord(payload);
    const dataArr = Array.isArray(root?.["data"]) ? root!["data"] as unknown[] : [];
    const first = asRecord(dataArr[0]) ?? root;
    const b64 = firstString(first?.["b64_json"], root?.["b64_json"]);
    const url = firstString(first?.["url"], root?.["url"]);
    let imageBytes: Uint8Array;
    if (b64) imageBytes = Uint8Array.from(Buffer.from(b64, "base64"));
    else if (url) {
      imageBytes = await downloadValidated(url, fetchImpl, options.lookup, settings.timeout_sec * 1000, IMAGE_MAX_BYTES, "图片产物");
    } else {
      throw new Error("外部图片接口响应缺少 b64_json 或 url");
    }
    const probed = assertSafeImageBytes(imageBytes);
    const ext = probed.format === "jpeg" ? "jpg" : probed.format;
    const cachedPath = cacheFile(dataDir, sha256, ext);
    writeAtomic(cachedPath, imageBytes);
    bumpBudgets(dataDir, "image", now);
    const dest = resolveSafeOutputPath(dataDir, cachedPath, req.output_dir, options.deliverablesDir);
    if (dest !== cachedPath) writeAtomic(dest, imageBytes);
    return {
      cache_hit: false,
      sha256,
      path: dest,
      bytes: imageBytes.byteLength,
      mime: probed.mime,
      format: probed.format,
      width: probed.width,
      height: probed.height,
    };
  } catch (err) {
    const message = redactSecrets(err instanceof Error ? err.message : String(err), [creds.api_key ?? ""]);
    throw new Error(message);
  } finally {
    active.image = Math.max(0, active.image - 1);
  }
}

export function readAudioSettingsViewWithStats(dataDir: string, env: Record<string, string | undefined> = process.env) {
  return readExternalAudioSettingsView(dataDir, getSyncMediaRuntimeStats(dataDir, "audio"), env);
}

export function readImageSettingsViewWithStats(dataDir: string, env: Record<string, string | undefined> = process.env) {
  return readExternalImageSettingsView(dataDir, getSyncMediaRuntimeStats(dataDir, "image"), env);
}
