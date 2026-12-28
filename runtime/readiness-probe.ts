import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import type { ReadinessStatus } from "../shared/route-decision";
import { videoProviderStatus } from "./video-provider-status";

export interface DependencyProbeItem {
  id: string;
  status: ReadinessStatus;
  detail: string;
  path?: string;
}

export interface LocalReadinessSnapshot {
  checked_at: string;
  ttl_ms: number;
  dependencies: {
    ffmpeg: DependencyProbeItem;
    chromium: DependencyProbeItem;
    cv2: DependencyProbeItem;
    effectcraft_cli: DependencyProbeItem;
    finn_archive: DependencyProbeItem;
    external_video_provider: DependencyProbeItem;
  };
}

export interface ReadinessProbePaths {
  root: string;
  library?: string;
  data?: string;
}

export interface CapabilityDependencyCheck {
  status: "ready" | "missing" | "unconfigured" | "unknown";
  missing?: string[];
  detail?: string;
}

const DEFAULT_TTL_MS = 60_000;
const cache = new Map<string, { expiresAt: number; snapshot: LocalReadinessSnapshot }>();

function findExecutableOnPath(names: readonly string[], envKey?: string): string | null {
  if (envKey) {
    const configured = process.env[envKey]?.trim();
    if (configured && isAbsolute(configured) && existsSync(configured)) return configured;
  }
  const pathDirs = (process.env.PATH ?? "")
    .split(delimiter)
    .filter((dir) => dir && isAbsolute(dir))
    .slice(0, 128);
  for (const dir of pathDirs) {
    for (const name of names) {
      const full = join(dir, name);
      if (existsSync(full)) return full;
    }
  }
  return null;
}

function probeFfmpeg(): DependencyProbeItem {
  const names = process.platform === "win32" ? ["ffmpeg.exe", "ffmpeg"] : ["ffmpeg"];
  const found = findExecutableOnPath(names, "FORMA_FFMPEG_BIN");
  if (found) return { id: "ffmpeg", status: "ready", detail: "本机 ffmpeg 已就绪", path: found };
  for (const fallback of ["/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg"]) {
    if (existsSync(fallback)) return { id: "ffmpeg", status: "ready", detail: "本机 ffmpeg 已就绪", path: fallback };
  }
  return { id: "ffmpeg", status: "missing", detail: "未检测到 ffmpeg 可执行文件" };
}

function probeChromium(): DependencyProbeItem {
  const candidates = [
    process.env["FORMA_CHROME_BIN"],
    process.env["CHROME_PATH"],
    process.env["CHROME"],
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ].filter((p): p is string => Boolean(p && p.trim()));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return { id: "chromium", status: "ready", detail: "本机 Chrome/Chromium 已就绪", path: candidate };
    }
  }
  const fromPath = findExecutableOnPath(["google-chrome", "chromium", "chromium-browser"]);
  if (fromPath) {
    return { id: "chromium", status: "ready", detail: "本机 Chrome/Chromium 已就绪", path: fromPath };
  }
  return { id: "chromium", status: "missing", detail: "未检测到 Chrome/Chromium，浏览器渲染路线受限" };
}

function probeCv2(): DependencyProbeItem {
  const py = process.platform === "win32" ? "python" : "python3";
  try {
    execFileSync(py, ["-c", "import cv2"], {
      timeout: 2000,
      stdio: "ignore",
      windowsHide: true,
    });
    return { id: "cv2", status: "ready", detail: "Python OpenCV (cv2) 已就绪" };
  } catch {
    return { id: "cv2", status: "missing", detail: "本机缺少 Python cv2（opencv-python）" };
  }
}

function probeEffectcraftCli(): DependencyProbeItem {
  const names = process.platform === "win32" ? ["effectcraft-cli.exe", "effectcraft-cli"] : ["effectcraft-cli"];
  const found = findExecutableOnPath(names, "FORMA_EFFECTCRAFT_BIN");
  if (found) {
    return { id: "effectcraft_cli", status: "ready", detail: "effectcraft-cli 已就绪", path: found };
  }
  return { id: "effectcraft_cli", status: "missing", detail: "本机缺少 effectcraft-cli 可执行文件" };
}

function probeFinnArchive(paths: ReadinessProbePaths): DependencyProbeItem {
  const libraryDir = paths.library ? resolve(paths.library) : resolve(paths.root, "library");
  const base = resolve(libraryDir, "guides/design-assets/kutzergast");
  const zips = ["kutzergast.zip", "finn-light.zip"];
  const present = zips.filter((name) => existsSync(resolve(base, name)));
  if (present.length === zips.length) {
    return { id: "finn_archive", status: "ready", detail: "Finn 原包 zip 已就绪", path: base };
  }
  const missing = zips.filter((name) => !present.includes(name));
  return {
    id: "finn_archive",
    status: "missing",
    detail: `缺少 Finn 原包：${missing.join("、")}`,
  };
}

function probeExternalVideoProvider(paths: ReadinessProbePaths): DependencyProbeItem {
  // Reads the remote Stage 3A/3B video provider settings (env > data/video-provider.secrets).
  // Stage B port will upgrade this to the multi-preset provider configuration.
  const dataDir = paths.data ? resolve(paths.data) : resolve(paths.root, "data");
  try {
    const status = videoProviderStatus(dataDir);
    if (status.configured) {
      return {
        id: "external_video_provider",
        status: "ready",
        detail: `外部视频模型已配置${status.base_url_host ? `（${status.base_url_host}）` : ""}`,
      };
    }
    return {
      id: "external_video_provider",
      status: "unconfigured",
      detail: status.api_key_set || status.base_url_set
        ? "外部视频模型配置不完整（需要同时设置地址与密钥）"
        : "尚未配置外部视频模型（可在设置页接入）",
    };
  } catch {
    return { id: "external_video_provider", status: "unconfigured", detail: "外部视频模型配置不可读" };
  }
}

export function clearReadinessCache(): void {
  cache.clear();
}

export function probeLocalReadiness(
  paths: ReadinessProbePaths,
  options: { refresh?: boolean; ttlMs?: number } = {},
): LocalReadinessSnapshot {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const key = `${resolve(paths.root)}::${paths.library ? resolve(paths.library) : ""}::${paths.data ? resolve(paths.data) : resolve(paths.root, "data")}`;
  const now = Date.now();
  const cached = cache.get(key);
  if (!options.refresh && cached && cached.expiresAt > now) {
    return cached.snapshot;
  }
  const snapshot: LocalReadinessSnapshot = {
    checked_at: new Date(now).toISOString(),
    ttl_ms: ttlMs,
    dependencies: {
      ffmpeg: probeFfmpeg(),
      chromium: probeChromium(),
      cv2: probeCv2(),
      effectcraft_cli: probeEffectcraftCli(),
      finn_archive: probeFinnArchive(paths),
      external_video_provider: probeExternalVideoProvider(paths),
    },
  };
  cache.set(key, { expiresAt: now + ttlMs, snapshot });
  return snapshot;
}

/**
 * Maps known capability slugs to their local runtime dependency check.
 * Unknown capabilities return { status: "unknown" } and incur zero ranking penalty.
 */
export function capabilityDependencyStatus(
  paths: ReadinessProbePaths,
  slug: string,
  options: { refresh?: boolean } = {},
): CapabilityDependencyCheck {
  const snap = probeLocalReadiness(paths, options);
  const deps = snap.dependencies;
  if (slug === "cinetic-fx") {
    return deps.cv2.status === "ready"
      ? { status: "ready", detail: deps.cv2.detail }
      : { status: "missing", missing: ["cv2"], detail: deps.cv2.detail };
  }
  if (slug === "effectcraft") {
    return deps.effectcraft_cli.status === "ready"
      ? { status: "ready", detail: deps.effectcraft_cli.detail }
      : { status: "missing", missing: ["effectcraft-cli"], detail: deps.effectcraft_cli.detail };
  }
  if (slug === "finn-qhd") {
    const missing: string[] = [];
    if (deps.finn_archive.status !== "ready") missing.push("finn原包");
    if (deps.chromium.status !== "ready") missing.push("chromium");
    if (deps.ffmpeg.status !== "ready") missing.push("ffmpeg");
    return missing.length === 0
      ? { status: "ready", detail: "Finn QHD 所需原包与浏览器均已就绪" }
      : { status: "missing", missing, detail: `缺少 ${missing.join("、")}` };
  }
  if (slug === "ffmpeg-editing") {
    return deps.ffmpeg.status === "ready"
      ? { status: "ready", detail: deps.ffmpeg.detail }
      : { status: "missing", missing: ["ffmpeg"], detail: deps.ffmpeg.detail };
  }
  if (slug === "external-i2v" || slug === "external-video") {
    return deps.external_video_provider.status === "ready"
      ? { status: "ready", detail: deps.external_video_provider.detail }
      : { status: "unconfigured", detail: deps.external_video_provider.detail };
  }
  return { status: "unknown" };
}
