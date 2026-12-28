import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";
import {
  MEDIA_PROVIDER_PRESETS,
  type ExternalVideoProbeResult,
  type ExternalVideoSettings,
  type MediaGenerationMode,
} from "../shared/media-provider";
import { validateExternalProviderUrl } from "./media-provider-config";
import {
  fetchExternalVideoWithSafeRedirects,
  type MediaLookup,
} from "./media-ssrf";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface AdapterSubmitInput {
  idempotency_key: string;
  prompt: string;
  mode: MediaGenerationMode;
  model: string;
  image_url?: string;
  last_frame_url?: string;
  duration_sec?: number;
  aspect_ratio?: string;
}

export interface AdapterSubmitOutput {
  remote_job_id: string;
  remote_status: string;
  download_url?: string;
}

export interface AdapterPollOutput {
  state: "pending" | "running" | "succeeded" | "failed" | "canceled";
  remote_status: string;
  download_url?: string;
  error?: string;
}

export interface AdapterDownloadOutput {
  path: string;
  bytes: number;
  content_type: string;
}

export interface MediaProviderAdapter {
  probe(): Promise<ExternalVideoProbeResult>;
  submit(req: AdapterSubmitInput): Promise<AdapterSubmitOutput>;
  poll(remoteJobId: string): Promise<AdapterPollOutput>;
  download(url: string, destPath: string): Promise<AdapterDownloadOutput>;
  cancel?(remoteJobId: string): Promise<{ canceled: boolean; detail?: string }>;
}

export interface HttpAdapterOptions {
  settings: ExternalVideoSettings;
  apiKey: string;
  fetchImpl?: FetchLike;
  maxDownloadBytes?: number;
  maxRedirects?: number;
  /** DNS resolver override (tests); defaults to node:dns lookup with per-address checks. */
  lookup?: MediaLookup;
}

export const DEFAULT_MAX_DOWNLOAD_BYTES = 250 * 1024 * 1024; // 250 MB
const DEFAULT_MAX_REDIRECTS = 3;

function joinEndpoint(baseUrl: string, path: string): string {
  const base = validateExternalProviderUrl(baseUrl).toString().replace(/\/+$/, "");
  const suffix = path.startsWith("/") ? path : `/${path}`;
  const full = `${base}${suffix}`;
  validateExternalProviderUrl(full);
  return full;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function firstString(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return undefined;
}

function extractRemoteJobId(payload: unknown): string | undefined {
  const root = asRecord(payload);
  if (!root) return undefined;
  const data = asRecord(root["data"]);
  return firstString(
    root["id"],
    root["task_id"],
    root["job_id"],
    data?.["id"],
    data?.["task_id"],
    data?.["job_id"],
  );
}

function extractRemoteStatus(payload: unknown): string {
  const root = asRecord(payload);
  if (!root) return "unknown";
  const data = asRecord(root["data"]);
  return (
    firstString(
      root["status"],
      root["state"],
      root["task_status"],
      data?.["status"],
      data?.["state"],
      data?.["task_status"],
    ) ?? "unknown"
  );
}

function extractDownloadUrl(payload: unknown): string | undefined {
  const root = asRecord(payload);
  if (!root) return undefined;
  const data = asRecord(root["data"]);
  const output = asRecord(root["output"]);
  const content = asRecord(root["content"]);
  const taskResult = asRecord(data?.["task_result"]);
  const videos = Array.isArray(taskResult?.["videos"]) ? taskResult["videos"] : null;
  const firstVideo = videos && videos.length > 0 ? asRecord(videos[0]) : null;
  const outputs = Array.isArray(root["outputs"]) ? root["outputs"] : Array.isArray(root["output"]) ? root["output"] : null;
  const firstOut = outputs && outputs.length > 0 ? outputs[0] : undefined;
  const firstOutObj = asRecord(firstOut);
  const dataArr = Array.isArray(root["data"]) ? root["data"] : null;
  const firstDataObj = dataArr && dataArr.length > 0 ? asRecord(dataArr[0]) : null;
  return firstString(
    root["video_url"],
    root["download_url"],
    root["url"],
    output?.["video_url"],
    output?.["url"],
    content?.["video_url"],
    content?.["url"],
    data?.["video_url"],
    data?.["download_url"],
    data?.["url"],
    firstVideo?.["url"],
    typeof firstOut === "string" ? firstOut : undefined,
    firstOutObj?.["url"],
    firstOutObj?.["video_url"],
    firstDataObj?.["url"],
    firstDataObj?.["video_url"],
  );
}

function extractErrorText(payload: unknown): string | undefined {
  const root = asRecord(payload);
  if (!root) return undefined;
  const err = asRecord(root["error"]);
  const data = asRecord(root["data"]);
  return firstString(
    typeof root["error"] === "string" ? root["error"] : undefined,
    err?.["message"],
    root["message"],
    root["task_status_msg"],
    data?.["task_status_msg"],
    data?.["error"],
  );
}

function normalizePollState(rawStatus: string): AdapterPollOutput["state"] {
  const s = rawStatus.trim().toLowerCase();
  if (["succeeded", "succeed", "completed", "complete", "done", "finished", "success"].includes(s)) {
    return "succeeded";
  }
  if (["failed", "fail", "error", "errored", "expired", "timeout"].includes(s)) {
    return "failed";
  }
  if (["canceled", "cancelled", "aborted"].includes(s)) {
    return "canceled";
  }
  if (["running", "processing", "in_progress", "generating", "rendering"].includes(s)) {
    return "running";
  }
  return "pending";
}

function isAllowedMediaContentType(contentType: string): boolean {
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!mime) return true; // Some CDNs omit content-type on signed MP4 URLs
  if (mime.startsWith("video/")) return true;
  if (mime === "application/octet-stream" || mime === "binary/octet-stream") return true;
  return false;
}

async function safeReadJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 300) };
  }
}

export function createHttpMediaProviderAdapter(options: HttpAdapterOptions): MediaProviderAdapter {
  const { settings, apiKey } = options;
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const maxDownloadBytes = options.maxDownloadBytes ?? DEFAULT_MAX_DOWNLOAD_BYTES;
  const redirectOptions = { maxRedirects: options.maxRedirects ?? DEFAULT_MAX_REDIRECTS, lookup: options.lookup };
  const presetMeta = MEDIA_PROVIDER_PRESETS[settings.preset] ?? MEDIA_PROVIDER_PRESETS["custom-http"];
  const timeoutMs = Math.max(5_000, settings.timeout_sec * 1000);

  function authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      ...extra,
    };
  }

  return {
    async probe(): Promise<ExternalVideoProbeResult> {
      const start = Date.now();
      let endpoint = "";
      try {
        endpoint = joinEndpoint(settings.base_url, presetMeta.probe_path);
        const res = await fetchExternalVideoWithSafeRedirects(
          fetchImpl,
          endpoint,
          {
            method: "GET",
            headers: authHeaders(),
            signal: AbortSignal.timeout(Math.min(timeoutMs, 15_000)),
          },
          redirectOptions,
        );
        const latency_ms = Math.max(0, Date.now() - start);
        if (res.ok) {
          return {
            ok: true,
            status: "ready",
            latency_ms,
            http_status: res.status,
            detail: `连接成功（HTTP ${res.status}，${latency_ms}ms）`,
            endpoint,
          };
        }
        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            status: "degraded",
            latency_ms,
            http_status: res.status,
            detail: `鉴权失败（HTTP ${res.status}），请检查 API Key`,
            endpoint,
          };
        }
        return {
          ok: false,
          status: "degraded",
          latency_ms,
          http_status: res.status,
          detail: `端点返回异常状态（HTTP ${res.status}）`,
          endpoint,
        };
      } catch (err) {
        const latency_ms = Math.max(0, Date.now() - start);
        return {
          ok: false,
          status: "degraded",
          latency_ms,
          detail: err instanceof Error ? err.message : "连接探测失败",
          endpoint: endpoint || undefined,
        };
      }
    },

    async submit(req: AdapterSubmitInput): Promise<AdapterSubmitOutput> {
      const endpoint = joinEndpoint(settings.base_url, presetMeta.submit_path);
      if (req.image_url) validateExternalProviderUrl(req.image_url);
      if (req.last_frame_url) validateExternalProviderUrl(req.last_frame_url);
      const body: Record<string, unknown> = {
        model: req.model,
        prompt: req.prompt,
        mode: req.mode,
      };
      if (req.image_url) body["image_url"] = req.image_url;
      if (req.last_frame_url) body["last_frame_url"] = req.last_frame_url;
      if (req.duration_sec !== undefined) body["duration"] = req.duration_sec;
      if (req.aspect_ratio) body["aspect_ratio"] = req.aspect_ratio;

      const res = await fetchExternalVideoWithSafeRedirects(
        fetchImpl,
        endpoint,
        {
          method: "POST",
          headers: authHeaders({
            "Content-Type": "application/json",
            "Idempotency-Key": req.idempotency_key,
          }),
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        },
        redirectOptions,
      );
      const payload = await safeReadJson(res);
      if (!res.ok) {
        const msg = extractErrorText(payload) ?? `HTTP ${res.status}`;
        throw new Error(`外部视频提交失败（HTTP ${res.status}）：${msg}`);
      }
      const remote_job_id = extractRemoteJobId(payload);
      if (!remote_job_id) {
        throw new Error("外部视频接口响应缺少远端任务 ID（id / task_id / job_id）");
      }
      return {
        remote_job_id,
        remote_status: extractRemoteStatus(payload),
        download_url: extractDownloadUrl(payload),
      };
    },

    async poll(remoteJobId: string): Promise<AdapterPollOutput> {
      const path = presetMeta.poll_path_template.replace("{id}", encodeURIComponent(remoteJobId));
      const endpoint = joinEndpoint(settings.base_url, path);
      const res = await fetchExternalVideoWithSafeRedirects(
        fetchImpl,
        endpoint,
        {
          method: "GET",
          headers: authHeaders(),
          signal: AbortSignal.timeout(timeoutMs),
        },
        redirectOptions,
      );
      const payload = await safeReadJson(res);
      if (!res.ok) {
        const msg = extractErrorText(payload) ?? `HTTP ${res.status}`;
        throw new Error(`查询远端视频任务失败（HTTP ${res.status}）：${msg}`);
      }
      const remote_status = extractRemoteStatus(payload);
      const state = normalizePollState(remote_status);
      return {
        state,
        remote_status,
        download_url: extractDownloadUrl(payload),
        error: state === "failed" ? (extractErrorText(payload) ?? "远端任务失败") : undefined,
      };
    },

    async download(url: string, destPath: string): Promise<AdapterDownloadOutput> {
      const safeUrl = validateExternalProviderUrl(url).toString();
      const res = await fetchExternalVideoWithSafeRedirects(
        fetchImpl,
        safeUrl,
        {
          method: "GET",
          signal: AbortSignal.timeout(timeoutMs),
        },
        redirectOptions,
      );
      if (!res.ok) {
        throw new Error(`下载视频产物失败（HTTP ${res.status}）`);
      }
      const contentType = res.headers.get("content-type") ?? "";
      if (!isAllowedMediaContentType(contentType)) {
        throw new Error(`拒绝下载非视频内容类型：${contentType}`);
      }
      const contentLengthHeader = res.headers.get("content-length");
      if (contentLengthHeader) {
        const declared = Number(contentLengthHeader);
        if (Number.isFinite(declared) && declared > maxDownloadBytes) {
          throw new Error(`视频产物超过大小上限（${declared} > ${maxDownloadBytes} 字节）`);
        }
      }
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      if (res.body) {
        const reader = res.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          totalBytes += value.byteLength;
          if (totalBytes > maxDownloadBytes) {
            try {
              await reader.cancel();
            } catch {
              // ignore
            }
            throw new Error(`视频产物超过大小上限（${maxDownloadBytes} 字节）`);
          }
          chunks.push(value);
        }
      } else {
        const buf = new Uint8Array(await res.arrayBuffer());
        totalBytes = buf.byteLength;
        if (totalBytes > maxDownloadBytes) {
          throw new Error(`视频产物超过大小上限（${maxDownloadBytes} 字节）`);
        }
        chunks.push(buf);
      }
      const merged = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      const target = resolve(destPath);
      const dir = dirname(target);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      const tmp = `${target}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
      try {
        writeFileSync(tmp, merged);
        renameSync(tmp, target);
      } catch (err) {
        if (existsSync(tmp)) {
          try {
            unlinkSync(tmp);
          } catch {
            // ignore
          }
        }
        throw err;
      }
      return {
        path: target,
        bytes: totalBytes,
        content_type: contentType || "video/mp4",
      };
    },

    async cancel(remoteJobId: string): Promise<{ canceled: boolean; detail?: string }> {
      if (!presetMeta.cancel_path_template) {
        return { canceled: false, detail: "当前供应商预设未提供远端取消端点，仅标记本地已取消" };
      }
      const path = presetMeta.cancel_path_template.replace("{id}", encodeURIComponent(remoteJobId));
      const endpoint = joinEndpoint(settings.base_url, path);
      const method = presetMeta.cancel_path_template.endsWith("/cancel") ? "POST" : "DELETE";
      const res = await fetchExternalVideoWithSafeRedirects(
        fetchImpl,
        endpoint,
        {
          method,
          headers: authHeaders(),
          signal: AbortSignal.timeout(Math.min(timeoutMs, 15_000)),
        },
        redirectOptions,
      );
      if (res.ok || res.status === 404) {
        return { canceled: true, detail: `远端已确认取消（HTTP ${res.status}）` };
      }
      return { canceled: false, detail: `远端取消返回 HTTP ${res.status}，已标记本地取消` };
    },
  };
}
