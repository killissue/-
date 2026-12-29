#!/usr/bin/env bun
// Evaluate a product-spec@1 cup, write a delivery pack, and optionally call forma-3d in a child process.
// Usage:
//   bun scripts/eval-product-spec.mjs --input docs/examples/cup-product-spec.json --out-dir work/product-spec-cup [--skip-3d]
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import {
  buildProductArtifacts,
  evaluateProductSpec,
} from "../shared/product-spec/index.ts";
import { inspectSvg } from "../shared/vector-design-unit/index.ts";

const FORMA_3D_PACKAGE = "forma-3d@0.4.5";
const EVAL_TIMEOUT_MS = 60_000;
const OUTPUT_LIMITS = {
  "product.forma": 64_000,
  "spec-sheet.svg": 256_000,
  "video-plan.json": 64_000,
  "receipt.json": 64_000,
  "model.glb": 8_000_000,
  "blueprint.svg": 512_000,
  "preview.png": 2_000_000,
};

function arg(name, fallback = "") {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1] && !process.argv[index + 1].startsWith("--")) {
    return process.argv[index + 1];
  }
  return fallback;
}

function fail(message, extra) {
  console.error(message);
  if (extra) console.error(typeof extra === "string" ? extra : JSON.stringify(extra, null, 2));
  process.exit(1);
}

function resolveInsideCwd(requested, label) {
  if (!requested) fail(`缺少 ${label}`);
  const cwd = process.cwd();
  const resolved = resolve(cwd, requested);
  const rel = relative(cwd, resolved);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    fail(`${label} 必须位于当前工作目录内`);
  }
  return { resolved, rel: rel || "." };
}

function writeLimited(dir, name, contents) {
  const path = resolve(dir, name);
  const bytes = typeof contents === "string" ? Buffer.byteLength(contents, "utf8") : contents.byteLength;
  const limit = OUTPUT_LIMITS[name];
  if (limit && bytes > limit) fail(`${name} 超过 ${limit} 字节上限`, { bytes, limit });
  writeFileSync(path, contents);
  return { path, bytes };
}

function assertFileLimit(dir, name) {
  const path = resolve(dir, name);
  if (!existsSync(path)) fail(`缺少产出文件 ${name}`);
  const bytes = statSync(path).size;
  const limit = OUTPUT_LIMITS[name];
  if (limit && bytes > limit) fail(`${name} 超过 ${limit} 字节上限`, { bytes, limit });
  if (bytes <= 0) fail(`${name} 为空`);
  return bytes;
}

function npmCommand() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function runForma3d(outDir, formaRel) {
  const cacheDir = resolve(process.cwd(), "work/tools/forma/npm-cache");
  mkdirSync(cacheDir, { recursive: true });
  const args = [
    "--cache", cacheDir,
    "exec", "--yes", "--ignore-scripts",
    `--package=${FORMA_3D_PACKAGE}`,
    "--",
    "forma", "eval", "--strict", "--scene",
    "--out", "model.glb",
    "--render", "preview.png",
    "--draw", "blueprint.svg",
    formaRel,
  ];
  const child = spawnSync(npmCommand(), args, {
    cwd: outDir,
    encoding: "utf8",
    timeout: EVAL_TIMEOUT_MS,
    maxBuffer: 2_000_000,
    windowsHide: true,
    env: { ...process.env, npm_config_ignore_scripts: "true" },
  });
  const stdout = child.stdout ?? "";
  const stderr = child.stderr ?? "";
  const combined = `${stdout}\n${stderr}`;
  if (child.error && child.error.code === "ETIMEDOUT") {
    return { ok: false, status: "timeout", stdout, stderr, wt_ok: false, nm_zero: false };
  }
  if (child.error) {
    return { ok: false, status: "spawn-error", stdout, stderr: String(child.error), wt_ok: false, nm_zero: false };
  }
  const wtOk = /WT=ok/.test(combined) && !/WT=OPEN/.test(combined);
  const nmZero = /NM=0/.test(combined) && !/NM=[1-9]/.test(combined);
  const ok = child.status === 0 && wtOk && nmZero;
  return {
    ok,
    status: ok ? "evaluated" : "failed",
    exit_code: child.status,
    stdout,
    stderr,
    wt_ok: wtOk,
    nm_zero: nmZero,
  };
}

const skip3d = process.argv.includes("--skip-3d");
const input = resolveInsideCwd(arg("--input"), "--input");
const outDir = resolveInsideCwd(arg("--out-dir"), "--out-dir");

if (!existsSync(input.resolved)) fail("找不到输入规格文件");
const raw = JSON.parse(readFileSync(input.resolved, "utf8"));
const evaluated = evaluateProductSpec(raw);
if (!evaluated.verification.passed) {
  mkdirSync(outDir.resolved, { recursive: true });
  const receipt = {
    schema: "product-spec-receipt@1",
    ok: false,
    input: input.rel,
    out_dir: outDir.rel,
    verification: evaluated.verification,
    forma_3d: { invoked: false, status: "skipped-verify-failed" },
  };
  writeLimited(outDir.resolved, "receipt.json", JSON.stringify(receipt, null, 2) + "\n");
  fail("产品规格未通过物理校验", evaluated.verification.checks.filter(item => !item.passed));
}

const artifacts = buildProductArtifacts(raw);
const svgCheck = inspectSvg(artifacts.specSheetSvg);
if (!svgCheck.ok) fail("规格卡 SVG 未通过安全校验", svgCheck.diagnostics);

mkdirSync(outDir.resolved, { recursive: true });
writeLimited(outDir.resolved, "product.forma", artifacts.forma);
writeLimited(outDir.resolved, "spec-sheet.svg", artifacts.specSheetSvg);
writeLimited(outDir.resolved, "video-plan.json", JSON.stringify(artifacts.videoPlan, null, 2) + "\n");

let forma3d = { invoked: false, status: skip3d ? "skipped" : "pending", wt_ok: null, nm_zero: null };
if (!skip3d) {
  forma3d = { invoked: true, ...runForma3d(outDir.resolved, "product.forma") };
  if (forma3d.ok) {
    assertFileLimit(outDir.resolved, "model.glb");
    assertFileLimit(outDir.resolved, "blueprint.svg");
    assertFileLimit(outDir.resolved, "preview.png");
  }
}

const receipt = {
  schema: "product-spec-receipt@1",
  ok: evaluated.verification.passed && (skip3d || forma3d.ok),
  schema_in: artifacts.spec.schema,
  kind: artifacts.spec.kind,
  name: artifacts.spec.name,
  input: input.rel,
  out_dir: outDir.rel,
  verification: artifacts.verification,
  homologous: {
    computed_volume_ml: artifacts.verification.annotations.geometric.computed_volume_ml,
    height_mm: artifacts.verification.annotations.geometric.height_mm,
    top_diameter_mm: artifacts.verification.annotations.geometric.top_diameter_mm,
    bottom_diameter_mm: artifacts.verification.annotations.geometric.bottom_diameter_mm,
    render_preview_note: artifacts.verification.annotations.render_preview.note,
  },
  outputs: {
    forma: "product.forma",
    spec_sheet: "spec-sheet.svg",
    video_plan: "video-plan.json",
    model_glb: skip3d ? null : "model.glb",
    blueprint_svg: skip3d ? null : "blueprint.svg",
    preview_png: skip3d ? null : "preview.png",
  },
  forma_3d: {
    invoked: forma3d.invoked,
    package: FORMA_3D_PACKAGE,
    isolation: "child-process-cli",
    ignore_scripts: true,
    timeout_ms: EVAL_TIMEOUT_MS,
    status: forma3d.status,
    wt_ok: forma3d.wt_ok,
    nm_zero: forma3d.nm_zero,
    exit_code: forma3d.exit_code ?? null,
  },
};
writeLimited(outDir.resolved, "receipt.json", JSON.stringify(receipt, null, 2) + "\n");

if (!receipt.ok) {
  fail("forma-3d 求值未通过 WT=ok / NM=0", { stdout: forma3d.stdout, stderr: forma3d.stderr });
}

console.log(JSON.stringify({
  ok: true,
  out_dir: outDir.rel,
  computed_volume_ml: receipt.homologous.computed_volume_ml,
  skip_3d: skip3d,
  forma_3d: receipt.forma_3d.status,
}, null, 2));
