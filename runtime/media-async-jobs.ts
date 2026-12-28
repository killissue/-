import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { isAbsolute, relative, resolve } from "node:path";
import {
  mediaJobRecordSchema,
  mediaJobSubmitRequestSchema,
  type ExternalVideoProbeResult,
  type MediaJobRecord,
  type MediaJobStatus,
  type MediaJobSubmitRequest,
  type ExternalVideoSettings,
} from "../shared/media-provider";
import {
  computeProviderReadiness,
  resolveProviderCredentials,
} from "./media-provider-config";
import {
  createHttpMediaProviderAdapter,
  type FetchLike,
  type MediaProviderAdapter,
} from "./media-provider-adapter";
import type { MediaLookup } from "./media-ssrf";

export const MEDIA_JOBS_FILE = "media-jobs.json";
export const MEDIA_JOBS_FORMAT = "forma-media-jobs@1";

const ACTIVE_STATUSES = new Set<MediaJobStatus>([
  "queued",
  "submitting",
  "submitted",
  "polling",
  "downloading",
]);

interface MediaJobsEnvelope {
  format: typeof MEDIA_JOBS_FORMAT;
  updated_at: string;
  jobs: MediaJobRecord[];
}

export interface MediaJobOptions {
  fetchImpl?: FetchLike;
  adapter?: MediaProviderAdapter;
  deliverablesDir?: string;
  env?: Record<string, string | undefined>;
  now?: () => Date;
  maxDownloadBytes?: number;
  autoDownload?: boolean;
  lookup?: MediaLookup;
}

const locks = new Map<string, Promise<void>>();

async function withDataDirLock<T>(dataDir: string, fn: () => Promise<T>): Promise<T> {
  const key = resolve(dataDir);
  const prev = locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((r) => {
    release = r;
  });
  const chain = prev.then(() => next);
  locks.set(key, chain);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(key) === chain) {
      locks.delete(key);
    }
  }
}

export function mediaJobsFilePath(dataDir: string): string {
  return resolve(dataDir, MEDIA_JOBS_FILE);
}

function readJobsEnvelope(dataDir: string): MediaJobsEnvelope {
  const file = mediaJobsFilePath(dataDir);
  if (!existsSync(file)) {
    return { format: MEDIA_JOBS_FORMAT, updated_at: "", jobs: [] };
  }
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<MediaJobsEnvelope>;
    const jobs: MediaJobRecord[] = [];
    if (Array.isArray(raw.jobs)) {
      for (const item of raw.jobs) {
        const parsed = mediaJobRecordSchema.safeParse(item);
        if (parsed.success) jobs.push(parsed.data);
      }
    }
    return {
      format: MEDIA_JOBS_FORMAT,
      updated_at: typeof raw.updated_at === "string" ? raw.updated_at : "",
      jobs,
    };
  } catch {
    return { format: MEDIA_JOBS_FORMAT, updated_at: "", jobs: [] };
  }
}

function writeJobsEnvelope(dataDir: string, envelope: MediaJobsEnvelope, now: Date): void {
  const dir = resolve(dataDir);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  const file = mediaJobsFilePath(dir);
  const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const payload = JSON.stringify({ ...envelope, updated_at: now.toISOString() }, null, 2) + "\n";
  writeFileSync(tmp, payload, "utf8");
  renameSync(tmp, file);
}

/** Returns YYYY-MM-DD in Asia/Shanghai (UTC+8) for daily budget rollover. */
function shanghaiDayKey(date: Date): string {
  const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

function computeRuntimeStats(jobs: readonly MediaJobRecord[], now: Date): {
  daily_spend_usd: number;
  active_jobs: number;
} {
  const today = shanghaiDayKey(now);
  let daily_spend_usd = 0;
  let active_jobs = 0;
  for (const job of jobs) {
    if (ACTIVE_STATUSES.has(job.status)) {
      active_jobs += 1;
    }
    // Count spend once a job has been submitted (has remote_job_id or succeeded/submitting)
    const createdDate = new Date(job.created_at);
    if (
      !Number.isNaN(createdDate.getTime()) &&
      shanghaiDayKey(createdDate) === today &&
      (Boolean(job.remote_job_id) || job.status === "submitting" || job.status === "succeeded")
    ) {
      daily_spend_usd += job.estimated_cost_usd;
    }
  }
  return {
    daily_spend_usd: Number(daily_spend_usd.toFixed(4)),
    active_jobs,
  };
}

function isWithinDir(target: string, base: string): boolean {
  const rel = relative(resolve(base), resolve(target));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function resolveSafeOutputPath(
  dataDir: string,
  jobId: string,
  outputDir?: string,
  deliverablesDir?: string,
): string {
  const safeId = jobId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const defaultDir = resolve(dataDir, "media-outputs");
  if (!outputDir?.trim()) {
    return resolve(defaultDir, `${safeId}.mp4`);
  }
  const candidateDir = isAbsolute(outputDir.trim())
    ? resolve(outputDir.trim())
    : resolve(dataDir, outputDir.trim());
  const allowedBases = [dataDir, ...(deliverablesDir ? [deliverablesDir] : [])];
  if (!allowedBases.some((base) => isWithinDir(candidateDir, base))) {
    throw new Error("output_dir 超出允许的数据或交付目录范围");
  }
  return resolve(candidateDir, `${safeId}.mp4`);
}

function buildAdapter(dataDir: string, options: MediaJobOptions): {
  adapter: MediaProviderAdapter;
  settings: ExternalVideoSettings;
} {
  const creds = resolveProviderCredentials(dataDir, options.env ?? process.env);
  const settings = creds.settings;
  const secret = { value: creds.api_key };
  const { readiness, detail } = computeProviderReadiness(settings, Boolean(secret.value));
  if (readiness !== "ready" || !secret.value) {
    throw new Error(detail);
  }
  const adapter =
    options.adapter ??
    createHttpMediaProviderAdapter({
      settings,
      apiKey: secret.value,
      fetchImpl: options.fetchImpl,
      maxDownloadBytes: options.maxDownloadBytes,
      lookup: options.lookup,
    });
  return { adapter, settings };
}

export function getMediaRuntimeStats(dataDir: string, now: Date = new Date()): {
  daily_spend_usd: number;
  active_jobs: number;
} {
  const env = readJobsEnvelope(dataDir);
  return computeRuntimeStats(env.jobs, now);
}

export function listMediaJobs(
  dataDir: string,
  filter: { status?: MediaJobStatus; limit?: number } = {},
): MediaJobRecord[] {
  const env = readJobsEnvelope(dataDir);
  const filtered = filter.status
    ? env.jobs.filter((j) => j.status === filter.status)
    : env.jobs;
  const sorted = [...filtered].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return filter.limit ? sorted.slice(0, filter.limit) : sorted;
}

export function getMediaJob(dataDir: string, jobId: string): MediaJobRecord | null {
  const env = readJobsEnvelope(dataDir);
  return env.jobs.find((j) => j.job_id === jobId) ?? null;
}

export async function probeExternalVideoProvider(
  dataDir: string,
  options: MediaJobOptions = {},
): Promise<ExternalVideoProbeResult> {
  const creds = resolveProviderCredentials(dataDir, options.env ?? process.env);
  const settings = creds.settings;
  const secret = { value: creds.api_key };
  const { readiness, detail } = computeProviderReadiness(settings, Boolean(secret.value));
  if (readiness !== "ready" || !secret.value) {
    return {
      ok: false,
      status: readiness,
      latency_ms: 0,
      detail,
    };
  }
  const adapter =
    options.adapter ??
    createHttpMediaProviderAdapter({
      settings,
      apiKey: secret.value,
      fetchImpl: options.fetchImpl,
      maxDownloadBytes: options.maxDownloadBytes,
      lookup: options.lookup,
    });
  return adapter.probe();
}

/**
 * Idempotent external video job submission.
 * Invariant: once a job has a remote_job_id, retries NEVER call adapter.submit() again.
 */
export async function submitMediaJob(
  dataDir: string,
  rawReq: MediaJobSubmitRequest,
  options: MediaJobOptions = {},
): Promise<MediaJobRecord> {
  const req = mediaJobSubmitRequestSchema.parse(rawReq);
  const getNow = options.now ?? (() => new Date());

  // Phase 1: check idempotency, circuit breakers, and reserve job slot under lock
  const reservation = await withDataDirLock(dataDir, async () => {
    const now = getNow();
    const envelope = readJobsEnvelope(dataDir);
    const existing = envelope.jobs.find((j) => j.idempotency_key === req.idempotency_key);

    if (existing) {
      if (existing.status === "succeeded" || existing.status === "canceled") {
        return { action: "return" as const, job: existing };
      }
      if (existing.remote_job_id) {
        // STRICT IDEMPOTENCY: never re-submit once remote_job_id is recorded.
        return { action: "resume_poll" as const, job: existing };
      }
      if (existing.status === "submitting") {
        return { action: "return" as const, job: existing };
      }
    }

    const { adapter, settings } = buildAdapter(dataDir, options);
    const stats = computeRuntimeStats(envelope.jobs, now);
    if (stats.active_jobs >= settings.max_concurrency) {
      throw new Error(
        `外部视频并发任务已达上限（${stats.active_jobs}/${settings.max_concurrency}），请等待现有任务完成`,
      );
    }
    const estimatedCost = req.estimated_cost_usd ?? settings.estimated_cost_per_clip_usd;
    if (settings.daily_budget_usd <= 0) {
      throw new Error("外部视频每日预算上限为 $0，已禁止自动提交任务");
    }
    if (stats.daily_spend_usd + estimatedCost > settings.daily_budget_usd + 1e-9) {
      throw new Error(
        `超出外部视频每日预算上限（今日已计 $${stats.daily_spend_usd.toFixed(2)} + 本次 $${estimatedCost.toFixed(2)} > 上限 $${settings.daily_budget_usd.toFixed(2)}）`,
      );
    }

    const jobId = existing?.job_id ?? `mjob_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const outputPath = resolveSafeOutputPath(
      dataDir,
      jobId,
      req.output_dir,
      options.deliverablesDir,
    );
    const model = req.model?.trim() || settings.model;
    const mode = req.mode ?? settings.default_mode;
    const record: MediaJobRecord = {
      job_id: jobId,
      idempotency_key: req.idempotency_key,
      provider_preset: settings.preset,
      model,
      mode,
      status: "submitting",
      output_path: outputPath,
      estimated_cost_usd: estimatedCost,
      created_at: existing?.created_at ?? now.toISOString(),
      updated_at: now.toISOString(),
      attempts: (existing?.attempts ?? 0) + 1,
    };

    const idx = envelope.jobs.findIndex((j) => j.job_id === jobId);
    if (idx >= 0) {
      envelope.jobs[idx] = record;
    } else {
      envelope.jobs.push(record);
    }
    writeJobsEnvelope(dataDir, envelope, now);
    return { action: "submit" as const, job: record, adapter };
  });

  if (reservation.action === "return") {
    return reservation.job;
  }
  if (reservation.action === "resume_poll") {
    return pollMediaJob(dataDir, reservation.job.job_id, options);
  }

  // Phase 2: perform remote submit outside lock, then persist remote_job_id immediately
  const { job, adapter } = reservation;
  try {
    const submitted = await adapter.submit({
      idempotency_key: req.idempotency_key,
      prompt: req.prompt,
      mode: job.mode,
      model: job.model,
      image_url: req.image_url,
      last_frame_url: req.last_frame_url,
      duration_sec: req.duration_sec,
      aspect_ratio: req.aspect_ratio,
    });
    return await withDataDirLock(dataDir, async () => {
      const now = getNow();
      const envelope = readJobsEnvelope(dataDir);
      const target = envelope.jobs.find((j) => j.job_id === job.job_id);
      if (!target) throw new Error(`任务记录丢失：${job.job_id}`);
      target.remote_job_id = submitted.remote_job_id;
      target.remote_status = submitted.remote_status;
      if (submitted.download_url) target.download_url = submitted.download_url;
      target.status = "submitted";
      target.error = undefined;
      target.updated_at = now.toISOString();
      writeJobsEnvelope(dataDir, envelope, now);
      return { ...target };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await withDataDirLock(dataDir, async () => {
      const now = getNow();
      const envelope = readJobsEnvelope(dataDir);
      const target = envelope.jobs.find((j) => j.job_id === job.job_id);
      if (target) {
        target.status = "failed";
        target.error = message;
        target.updated_at = now.toISOString();
        writeJobsEnvelope(dataDir, envelope, now);
      }
    });
    throw err;
  }
}

export async function pollMediaJob(
  dataDir: string,
  jobId: string,
  options: MediaJobOptions = {},
): Promise<MediaJobRecord> {
  const getNow = options.now ?? (() => new Date());
  const autoDownload = options.autoDownload ?? true;

  const prepared = await withDataDirLock(dataDir, async () => {
    const now = getNow();
    const envelope = readJobsEnvelope(dataDir);
    const target = envelope.jobs.find((j) => j.job_id === jobId);
    if (!target) {
      throw new Error(`未找到外部视频任务：${jobId}`);
    }
    if (target.status === "succeeded" || target.status === "canceled") {
      return { action: "return" as const, job: { ...target } };
    }
    if (!target.remote_job_id) {
      throw new Error(`任务 ${jobId} 尚未获得 remote_job_id，无法轮询`);
    }
    const { adapter } = buildAdapter(dataDir, options);
    if (target.status === "downloading" && target.download_url) {
      return { action: "download_only" as const, job: { ...target }, adapter };
    }
    target.status = "polling";
    target.updated_at = now.toISOString();
    writeJobsEnvelope(dataDir, envelope, now);
    return { action: "poll" as const, job: { ...target }, adapter };
  });

  if (prepared.action === "return") {
    return prepared.job;
  }

  const { adapter } = prepared;
  let downloadUrl = prepared.job.download_url;

  if (prepared.action === "poll") {
    try {
      const polled = await adapter.poll(prepared.job.remote_job_id!);
      if (polled.state === "failed") {
        return await withDataDirLock(dataDir, async () => {
          const now = getNow();
          const envelope = readJobsEnvelope(dataDir);
          const target = envelope.jobs.find((j) => j.job_id === jobId)!;
          target.status = "failed";
          target.remote_status = polled.remote_status;
          target.error = polled.error ?? "远端任务失败";
          target.updated_at = now.toISOString();
          writeJobsEnvelope(dataDir, envelope, now);
          return { ...target };
        });
      }
      if (polled.state === "canceled") {
        return await withDataDirLock(dataDir, async () => {
          const now = getNow();
          const envelope = readJobsEnvelope(dataDir);
          const target = envelope.jobs.find((j) => j.job_id === jobId)!;
          target.status = "canceled";
          target.remote_status = polled.remote_status;
          target.updated_at = now.toISOString();
          writeJobsEnvelope(dataDir, envelope, now);
          return { ...target };
        });
      }
      if (polled.state !== "succeeded") {
        return await withDataDirLock(dataDir, async () => {
          const now = getNow();
          const envelope = readJobsEnvelope(dataDir);
          const target = envelope.jobs.find((j) => j.job_id === jobId)!;
          target.status = "polling";
          target.remote_status = polled.remote_status;
          target.updated_at = now.toISOString();
          writeJobsEnvelope(dataDir, envelope, now);
          return { ...target };
        });
      }
      downloadUrl = polled.download_url ?? downloadUrl;
      await withDataDirLock(dataDir, async () => {
        const now = getNow();
        const envelope = readJobsEnvelope(dataDir);
        const target = envelope.jobs.find((j) => j.job_id === jobId)!;
        target.remote_status = polled.remote_status;
        if (downloadUrl) target.download_url = downloadUrl;
        target.status = autoDownload && downloadUrl ? "downloading" : "succeeded";
        target.error = undefined;
        target.updated_at = now.toISOString();
        writeJobsEnvelope(dataDir, envelope, now);
      });
      if (!autoDownload || !downloadUrl) {
        return getMediaJob(dataDir, jobId)!;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await withDataDirLock(dataDir, async () => {
        const now = getNow();
        const envelope = readJobsEnvelope(dataDir);
        const target = envelope.jobs.find((j) => j.job_id === jobId);
        if (target) {
          target.status = "failed";
          target.error = message;
          target.updated_at = now.toISOString();
          writeJobsEnvelope(dataDir, envelope, now);
        }
      });
      throw err;
    }
  }

  // Download phase
  const destPath = prepared.job.output_path ?? resolveSafeOutputPath(dataDir, jobId);
  try {
    const downloaded = await adapter.download(downloadUrl!, destPath);
    return await withDataDirLock(dataDir, async () => {
      const now = getNow();
      const envelope = readJobsEnvelope(dataDir);
      const target = envelope.jobs.find((j) => j.job_id === jobId)!;
      target.status = "succeeded";
      target.output_path = downloaded.path;
      target.error = undefined;
      target.updated_at = now.toISOString();
      writeJobsEnvelope(dataDir, envelope, now);
      return { ...target };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await withDataDirLock(dataDir, async () => {
      const now = getNow();
      const envelope = readJobsEnvelope(dataDir);
      const target = envelope.jobs.find((j) => j.job_id === jobId);
      if (target) {
        // Keep download_url + remote_job_id so retry can resume download without re-submitting
        target.status = "failed";
        target.error = message;
        target.updated_at = now.toISOString();
        writeJobsEnvelope(dataDir, envelope, now);
      }
    });
    throw err;
  }
}

export async function cancelMediaJob(
  dataDir: string,
  jobId: string,
  options: MediaJobOptions = {},
): Promise<MediaJobRecord> {
  const getNow = options.now ?? (() => new Date());
  const existing = getMediaJob(dataDir, jobId);
  if (!existing) {
    throw new Error(`未找到外部视频任务：${jobId}`);
  }
  if (existing.status === "succeeded" || existing.status === "canceled") {
    return existing;
  }
  if (existing.remote_job_id) {
    try {
      const { adapter } = buildAdapter(dataDir, options);
      if (adapter.cancel) {
        await adapter.cancel(existing.remote_job_id);
      }
    } catch {
      // Best-effort remote cancel; always mark local job canceled.
    }
  }
  return await withDataDirLock(dataDir, async () => {
    const now = getNow();
    const envelope = readJobsEnvelope(dataDir);
    const target = envelope.jobs.find((j) => j.job_id === jobId);
    if (!target) throw new Error(`未找到外部视频任务：${jobId}`);
    target.status = "canceled";
    target.updated_at = now.toISOString();
    writeJobsEnvelope(dataDir, envelope, now);
    return { ...target };
  });
}
