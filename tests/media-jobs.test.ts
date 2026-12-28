import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { testDir } from "../scripts/lib/test-work.mjs";
import { saveExternalVideoSettings } from "../runtime/media-provider-config";
import {
  cancelMediaJob,
  getMediaJob,
  getMediaRuntimeStats,
  pollMediaJob,
  probeExternalVideoProvider,
  submitMediaJob,
} from "../runtime/media-jobs";
import type { FetchLike } from "../runtime/media-provider-adapter";

const publicLookup = async () => ["1.1.1.1"];

function configureProvider(dir: string, overrides: Record<string, unknown> = {}) {
  saveExternalVideoSettings(
    dir,
    {
      enabled: true,
      preset: "openai-compatible",
      base_url: "https://api.example.com/v1",
      model: "sora-2",
      max_concurrency: 2,
      daily_budget_usd: 10,
      estimated_cost_per_clip_usd: 0.5,
      api_key: "sk-test-video-key-1234",
      ...overrides,
    },
    {},
    {},
  );
}

test("full submit -> poll -> download lifecycle with strict remote_job_id idempotency", async () => {
  const dir = testDir("media-jobs-lifecycle");
  configureProvider(dir);

  let submitCount = 0;
  let pollCount = 0;
  let downloadAttempts = 0;
  const fakeMp4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);

  const mockFetch: FetchLike = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method === "GET" && url.endsWith("/models")) {
      return new Response(JSON.stringify({ data: [{ id: "sora-2" }] }), { status: 200 });
    }
    if (method === "POST" && url.endsWith("/videos/generations")) {
      submitCount += 1;
      return new Response(JSON.stringify({ id: "remote_vid_001", status: "queued" }), { status: 200 });
    }
    if (method === "GET" && url.endsWith("/videos/generations/remote_vid_001")) {
      pollCount += 1;
      if (pollCount === 1) {
        return new Response(JSON.stringify({ id: "remote_vid_001", status: "processing" }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          id: "remote_vid_001",
          status: "succeeded",
          video_url: "https://cdn.example.com/outputs/remote_vid_001.mp4",
        }),
        { status: 200 },
      );
    }
    if (method === "GET" && url === "https://cdn.example.com/outputs/remote_vid_001.mp4") {
      downloadAttempts += 1;
      if (downloadAttempts === 1) {
        return new Response("temporary error", { status: 503 });
      }
      return new Response(fakeMp4, {
        status: 200,
        headers: { "content-type": "video/mp4", "content-length": String(fakeMp4.byteLength) },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const probe = await probeExternalVideoProvider(dir, { fetchImpl: mockFetch, env: {}, lookup: publicLookup });
  expect(probe.ok).toBe(true);
  expect(probe.status).toBe("ready");

  const submitted = await submitMediaJob(
    dir,
    { idempotency_key: "shot-01-take-1", prompt: "卡通角色在客厅挥手微笑" },
    { fetchImpl: mockFetch, env: {}, lookup: publicLookup },
  );
  expect(submitted.status).toBe("submitted");
  expect(submitted.remote_job_id).toBe("remote_vid_001");
  expect(submitCount).toBe(1);

  // Calling submitMediaJob again with same idempotency_key must NOT call POST submit again!
  const resumedRunning = await submitMediaJob(
    dir,
    { idempotency_key: "shot-01-take-1", prompt: "卡通角色在客厅挥手微笑" },
    { fetchImpl: mockFetch, env: {}, lookup: publicLookup },
  );
  expect(submitCount).toBe(1);
  expect(resumedRunning.status).toBe("polling");
  expect(resumedRunning.remote_status).toBe("processing");

  // Next poll succeeds remotely, but first download fails with 503
  await expect(
    pollMediaJob(dir, submitted.job_id, { fetchImpl: mockFetch, env: {}, lookup: publicLookup }),
  ).rejects.toThrow(/503/);
  expect(submitCount).toBe(1);

  // Retry via submitMediaJob with same idempotency_key still NEVER re-submits; it resumes & downloads!
  const completed = await submitMediaJob(
    dir,
    { idempotency_key: "shot-01-take-1", prompt: "卡通角色在客厅挥手微笑" },
    { fetchImpl: mockFetch, env: {}, lookup: publicLookup },
  );
  expect(submitCount).toBe(1);
  expect(completed.status).toBe("succeeded");
  expect(completed.output_path).toBeDefined();
  expect(existsSync(completed.output_path!)).toBe(true);
  expect(new Uint8Array(readFileSync(completed.output_path!))).toEqual(fakeMp4);
});

test("concurrency and daily budget circuit breakers block excess submissions without remote calls", async () => {
  const dir = testDir("media-jobs-breakers");
  configureProvider(dir, {
    max_concurrency: 1,
    daily_budget_usd: 1.0,
    estimated_cost_per_clip_usd: 0.6,
  });

  let remoteCalls = 0;
  const mockFetch: FetchLike = async (input, init) => {
    remoteCalls += 1;
    const url = String(input);
    if (init?.method === "POST" && url.endsWith("/videos/generations")) {
      return new Response(JSON.stringify({ id: `remote_${remoteCalls}`, status: "queued" }), { status: 200 });
    }
    if (init?.method === "POST" && url.endsWith("/cancel")) {
      return new Response(JSON.stringify({ canceled: true }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };

  const j1 = await submitMediaJob(dir, { idempotency_key: "k1", prompt: "镜头 1" }, { fetchImpl: mockFetch, env: {}, lookup: publicLookup });
  expect(remoteCalls).toBe(1);

  // Second concurrent job blocked by max_concurrency = 1
  await expect(
    submitMediaJob(dir, { idempotency_key: "k2", prompt: "镜头 2" }, { fetchImpl: mockFetch, env: {}, lookup: publicLookup }),
  ).rejects.toThrow(/并发任务已达上限/);
  expect(remoteCalls).toBe(1);

  // Cancel j1 to free concurrency slot (daily spend remains $0.60 because remote job was submitted)
  const canceled = await cancelMediaJob(dir, j1.job_id, { fetchImpl: mockFetch, env: {}, lookup: publicLookup });
  expect(canceled.status).toBe("canceled");
  expect(getMediaJob(dir, j1.job_id)?.status).toBe("canceled");
  const stats = getMediaRuntimeStats(dir);
  expect(stats.active_jobs).toBe(0);
  expect(stats.daily_spend_usd).toBe(0.6);

  // Now j2 ($0.60) exceeds daily budget $1.00 ($0.60 + $0.60 > $1.00)
  const callsBeforeBudgetBlock = remoteCalls;
  await expect(
    submitMediaJob(dir, { idempotency_key: "k2", prompt: "镜头 2" }, { fetchImpl: mockFetch, env: {}, lookup: publicLookup }),
  ).rejects.toThrow(/每日预算上限/);
  expect(remoteCalls).toBe(callsBeforeBudgetBlock);

  // Budget = 0 forbids auto submit
  configureProvider(dir, { daily_budget_usd: 0 });
  await expect(
    submitMediaJob(dir, { idempotency_key: "k3", prompt: "镜头 3", estimated_cost_usd: 0 }, { fetchImpl: mockFetch, env: {}, lookup: publicLookup }),
  ).rejects.toThrow(/每日预算上限为 \$0/);
});

test("download rejects disallowed Content-Type, oversized payload, and path traversal in output_dir", async () => {
  const dir = testDir("media-jobs-download-safety");
  configureProvider(dir);

  await expect(
    submitMediaJob(
      dir,
      { idempotency_key: "escape-1", prompt: "test", output_dir: "../../etc" },
      {
        env: {},
        lookup: publicLookup,
        fetchImpl: async () => new Response(JSON.stringify({ id: "r1", status: "queued" }), { status: 200 }),
      },
    ),
  ).rejects.toThrow(/超出允许/);

  const htmlFetch: FetchLike = async (input, init) => {
    const url = String(input);
    if (init?.method === "POST") return new Response(JSON.stringify({ id: "r_html", status: "queued" }), { status: 200 });
    if (url.includes("/videos/generations/")) {
      return new Response(JSON.stringify({ id: "r_html", status: "succeeded", video_url: "https://cdn.example.com/a.html" }), { status: 200 });
    }
    return new Response("<html>not a video</html>", { status: 200, headers: { "content-type": "text/html" } });
  };
  const j = await submitMediaJob(dir, { idempotency_key: "bad-ct", prompt: "test" }, { fetchImpl: htmlFetch, env: {}, lookup: publicLookup });
  await expect(pollMediaJob(dir, j.job_id, { fetchImpl: htmlFetch, env: {}, lookup: publicLookup })).rejects.toThrow(/非视频内容类型/);

  const bigFetch: FetchLike = async (input, init) => {
    const url = String(input);
    if (init?.method === "POST") return new Response(JSON.stringify({ id: "r_big", status: "queued" }), { status: 200 });
    if (url.includes("/videos/generations/")) {
      return new Response(JSON.stringify({ id: "r_big", status: "succeeded", video_url: "https://cdn.example.com/big.mp4" }), { status: 200 });
    }
    return new Response(new Uint8Array(2048), { status: 200, headers: { "content-type": "video/mp4" } });
  };
  const jBig = await submitMediaJob(dir, { idempotency_key: "too-big", prompt: "test" }, { fetchImpl: bigFetch, env: {}, lookup: publicLookup });
  await expect(
    pollMediaJob(dir, jBig.job_id, { fetchImpl: bigFetch, env: {}, lookup: publicLookup, maxDownloadBytes: 512 }),
  ).rejects.toThrow(/大小上限/);
});
