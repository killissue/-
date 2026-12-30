import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { inspectSvg, sanitizeSvg } from "../../../../shared/vector-design-unit/index.ts";
import { BusinessError } from "./audit";

const FORMA_3D_PACKAGE = "forma-3d@0.4.5";
const FORMA_3D_VERSION = "0.4.5";
const EVAL_TIMEOUT_MS = 60_000;
const OUTPUT_LIMITS: Record<string, number> = {
  "product.forma": 64_000,
  "spec-sheet.svg": 256_000,
  "blueprint.svg": 256_000,
  "blueprint-3d.svg": 512_000,
  "model.glb": 8_000_000,
  "preview.png": 2_000_000,
};

function isInside(base: string, target: string): boolean {
  const rel = relative(base, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function nearestExisting(path: string): string {
  let current = path;
  while (true) {
    try {
      lstatSync(current);
      return current;
    } catch {
      const parent = dirname(current);
      if (parent === current) return current;
      current = parent;
    }
  }
}

export function resolveProjectArtifactDir(dataDir: string, projectId: number): string {
  if (!Number.isInteger(projectId) || projectId <= 0) throw new BusinessError("项目编号不正确");
  const base = realpathSync(dataDir);
  const requested = resolve(base, "product-spec", String(projectId));
  if (!isInside(base, requested)) throw new BusinessError("产物路径必须位于项目数据目录内");
  mkdirSync(requested, { recursive: true });
  const existing = nearestExisting(requested);
  const realExisting = realpathSync(existing);
  if (!isInside(base, realExisting)) throw new BusinessError("产物路径必须位于项目数据目录内");
  const real = realpathSync(requested);
  if (!isInside(base, real)) throw new BusinessError("产物路径必须位于项目数据目录内");
  return real;
}

export function writeArtifactFile(dir: string, name: string, contents: string): { path: string; bytes: number } {
  if (!Object.hasOwn(OUTPUT_LIMITS, name) || name.includes("..") || name.includes("/") || name.includes("\\")) {
    throw new BusinessError("不允许写入该产物文件名");
  }
  const path = resolve(dir, name);
  const realDir = realpathSync(dir);
  if (!isInside(realDir, path) && path !== realDir) throw new BusinessError("产物路径必须位于项目数据目录内");
  const bytes = Buffer.byteLength(contents, "utf8");
  const limit = OUTPUT_LIMITS[name]!;
  if (bytes > limit) throw new BusinessError(`${name} 超过 ${limit} 字节上限`);
  writeFileSync(path, contents);
  const realFile = realpathSync(path);
  if (!isInside(realDir, realFile)) throw new BusinessError("产物路径必须位于项目数据目录内");
  return { path: realFile, bytes };
}

export function assertSafeSvg(svg: string, label: string): string {
  const inspected = inspectSvg(svg);
  if (!inspected.ok) {
    throw new BusinessError(`${label} 未通过 SVG 安全校验`);
  }
  return sanitizeSvg(svg);
}

function npmCommand(): string {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function forma3dCacheHit(cacheDir: string): boolean {
  const npxRoot = resolve(cacheDir, "_npx");
  if (!existsSync(npxRoot)) return false;
  for (const entry of readdirSync(npxRoot)) {
    const pkgPath = resolve(npxRoot, entry, "node_modules/forma-3d/package.json");
    if (!existsSync(pkgPath)) continue;
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: string };
      if (pkg?.version === FORMA_3D_VERSION) return true;
    } catch {
      // Ignore unreadable cache entries and keep scanning.
    }
  }
  return false;
}

export function runIsolatedForma3d(root: string, artifactDir: string): {
  ok: boolean;
  status: string;
  stdout: string;
  stderr: string;
  offline: boolean;
} {
  const cacheDir = resolve(root, "work/tools/forma/npm-cache");
  mkdirSync(cacheDir, { recursive: true });
  const offline = forma3dCacheHit(cacheDir);
  const cwd = realpathSync(artifactDir);
  const args = [
    "--cache", cacheDir,
    "exec", "--yes", "--ignore-scripts",
    ...(offline ? ["--offline"] : []),
    `--package=${FORMA_3D_PACKAGE}`,
    "--",
    "forma", "eval", "--strict", "--scene",
    "--out", "model.glb",
    "--render", "preview.png",
    "--draw", "blueprint-3d.svg",
    "product.forma",
  ];
  const child = spawnSync(npmCommand(), args, {
    cwd,
    encoding: "utf8",
    timeout: EVAL_TIMEOUT_MS,
    maxBuffer: 2_000_000,
    windowsHide: true,
    env: { ...process.env, npm_config_ignore_scripts: "true" },
  });
  const stdout = child.stdout ?? "";
  const stderr = child.stderr ?? "";
  if (child.error && (child.error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
    return { ok: false, status: "timeout", stdout, stderr, offline };
  }
  if (child.error) {
    return { ok: false, status: "spawn-error", stdout, stderr: String(child.error), offline };
  }
  const combined = `${stdout}\n${stderr}`;
  const wtOk = /WT=ok/.test(combined) && !/WT=OPEN/.test(combined);
  const nmZero = /NM=0/.test(combined) && !/NM=[1-9]/.test(combined);
  const ok = child.status === 0 && wtOk && nmZero;
  if (ok) {
    for (const name of ["model.glb", "preview.png", "blueprint-3d.svg"]) {
      const path = resolve(cwd, name);
      if (!existsSync(path)) return { ok: false, status: "missing-output", stdout, stderr, offline };
      const bytes = statSync(path).size;
      const limit = OUTPUT_LIMITS[name]!;
      if (bytes <= 0 || bytes > limit) return { ok: false, status: "output-limit", stdout, stderr, offline };
    }
  }
  return { ok, status: ok ? "evaluated" : "failed", stdout, stderr, offline };
}
