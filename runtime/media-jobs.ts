import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  conditioningPacketSchema, degradeConditioningPacket, DEFAULT_VIDEO_PROVIDER,
  packetDigestInput, type ConditioningPacket, type MediaProviderCapability,
} from "../shared/media-providers";
import { validatePacketAssets } from "./media-assets";
import { redactSecrets } from "./media-secrets";
import { resolveProviderCredentials } from "./media-provider-config";
import { assertExternalVideoResolved } from "./media-ssrf";

export type MediaTransport = (input: {
  url: string;
  apiKey: string;
  packet: ConditioningPacket;
  seed?: number;
}) => Promise<{ job_id: string; status: "queued" | "ready"; output_rel_path?: string }>;

export type MediaJobRequest = {
  project_id: number;
  packet_path: string;
  artifact_root: string;
  allow_local_only_upload?: boolean;
  force_reroll?: boolean;
  seed?: number;
  provider?: MediaProviderCapability;
};

type CacheEntry = { packet_sha256: string; seed?: number; result: unknown; at: string };

const inflight = new Map<string, Promise<unknown>>();
let active = 0;
const MAX_CONCURRENCY = 2;
const MAX_BUDGET = 20;
let spent = 0;

export function resetMediaJobGuards() {
  inflight.clear();
  active = 0;
  spent = 0;
}

export function packetSha256(packet: Pick<ConditioningPacket, "assets" | "pass" | "source">) {
  return createHash("sha256").update(packetDigestInput(packet)).digest("hex");
}

function cachePath(dataDir: string) {
  return resolve(dataDir, "media-job-cache.json");
}

function readCache(dataDir: string): Record<string, CacheEntry> {
  const path = cachePath(dataDir);
  if (!existsSync(path)) return {};
  try { return JSON.parse(readFileSync(path, "utf8")) as Record<string, CacheEntry>; }
  catch { return {}; }
}

function writeCache(dataDir: string, cache: Record<string, CacheEntry>) {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(cachePath(dataDir), JSON.stringify(cache));
}

export function loadConditioningPacket(packetPath: string) {
  return conditioningPacketSchema.parse(JSON.parse(readFileSync(packetPath, "utf8")));
}

export async function runMediaJob(
  dataDir: string,
  request: MediaJobRequest,
  transport: MediaTransport,
  lookup?: (hostname: string) => Promise<string[]>,
) {
  if (spent >= MAX_BUDGET) throw new Error("外部视频预算已用尽");
  if (active >= MAX_CONCURRENCY) throw new Error("外部视频并发已满，请稍后再试");
  const packet = loadConditioningPacket(resolve(request.artifact_root, request.packet_path));
  const digest = packetSha256(packet);
  if (packet.packet_sha256 !== digest) throw new Error("conditioning packet 摘要不匹配");
  if (packet.source.contains_local_only && request.allow_local_only_upload !== true) {
    throw new Error("本地限定素材默认禁止外传，请先解锁或导出纯粘土几何");
  }
  await validatePacketAssets(request.artifact_root, packet.assets);
  const provider = request.provider ?? DEFAULT_VIDEO_PROVIDER;
  const degraded = degradeConditioningPacket(packet, provider.supported_conditioning);
  // Unified credentials: remote Stage 3A env/file plus Stage B preset env keys and secrets.json.
  const credentials = resolveProviderCredentials(dataDir);
  const secrets = { api_key: credentials.api_key ?? undefined, base_url: credentials.base_url || undefined };
  if (!secrets.api_key || !secrets.base_url) throw new Error("未配置外部视频提供方密钥或地址");
  const url = await assertExternalVideoResolved(secrets.base_url, lookup);
  const cache = readCache(dataDir);
  const cacheKey = digest + ":" + String(request.seed ?? "");
  if (!request.force_reroll && cache[cacheKey]) {
    return { cache_hit: true, packet_sha256: digest, degraded: degraded.degraded, notes: degraded.notes, result: cache[cacheKey]!.result };
  }
  if (inflight.has(cacheKey) && !request.force_reroll) return inflight.get(cacheKey);
  const task = (async () => {
    active += 1;
    spent += 1;
    try {
      const result = await transport({
        url: url.href,
        apiKey: secrets.api_key!,
        packet: degraded.packet,
        ...(request.seed !== undefined ? { seed: request.seed } : {}),
      });
      cache[cacheKey] = { packet_sha256: digest, seed: request.seed, result, at: new Date().toISOString() };
      writeCache(dataDir, cache);
      return { cache_hit: false, packet_sha256: digest, degraded: degraded.degraded, notes: degraded.notes, result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(redactSecrets(message, [secrets.api_key ?? ""]));
    } finally {
      active -= 1;
      inflight.delete(cacheKey);
    }
  })();
  inflight.set(cacheKey, task);
  return task;
}

// Local Stage B persistent async job state machine (idempotent submit, poll, download, cancel).
export {
  MEDIA_JOBS_FILE,
  MEDIA_JOBS_FORMAT,
  mediaJobsFilePath,
  getMediaRuntimeStats,
  listMediaJobs,
  getMediaJob,
  probeExternalVideoProvider,
  submitMediaJob,
  pollMediaJob,
  cancelMediaJob,
  type MediaJobOptions,
} from "./media-async-jobs";
