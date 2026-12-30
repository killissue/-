import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import {
  buildProductArtifacts,
  evaluateProductSpec,
  formatMl,
  formatMm,
  generateCupForma,
  parseProductSpec,
  verifyProductSpec,
} from "../shared/product-spec/index.ts";
import { inspectSvg, sanitizeSvg } from "../shared/vector-design-unit/index.ts";

const root = resolve(import.meta.dir, "..");
const sample = JSON.parse(readFileSync(resolve(root, "docs/examples/cup-product-spec.json"), "utf8"));

function cloneSample() {
  return structuredClone(sample);
}

async function runCli(args: string[], cwd = root) {
  const child = Bun.spawn([process.execPath, resolve(root, "scripts/eval-product-spec.mjs"), ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

test("valid office mug passes physics checks and builds homologous artifacts", () => {
  const spec = parseProductSpec(sample);
  const { verification } = evaluateProductSpec(spec);
  expect(verification.passed).toBe(true);
  expect(verification.computed.computed_volume_ml).toBeGreaterThan(350);
  expect(Math.abs(verification.computed.computed_volume_ml - spec.target_volume_ml) / spec.target_volume_ml).toBeLessThanOrEqual(0.08);

  const artifacts = buildProductArtifacts(spec);
  const volume = formatMl(verification.annotations.geometric.computed_volume_ml);
  const height = formatMm(verification.annotations.geometric.height_mm);
  expect(artifacts.forma).toContain(`computed_volume_ml=${volume} ml`);
  expect(artifacts.forma).toContain(`height_mm=${height} mm`);
  expect(artifacts.forma).toContain("units(\"mm\")");
  expect(artifacts.forma).toContain("cup_body");
  expect(artifacts.forma).toContain("cup_handle");
  expect(artifacts.forma).toContain("cup_lid");
  expect(artifacts.specSheetSvg).toContain(`${volume} ml`);
  expect(artifacts.specSheetSvg).toContain(`${height} mm`);
  expect(artifacts.specSheetSvg).toContain("几何实算");
  expect(artifacts.specSheetSvg).toContain("渲染示意");
  expect(artifacts.blueprintSvg).toContain("FIG. 02 爆炸");
  expect(sanitizeSvg(artifacts.blueprintSvg)).toContain("cup-blueprint");
  expect(artifacts.videoPlan.shots.map(shot => shot.id)).toEqual([
    "hero-open", "orbit-dims", "section-capacity", "close-points",
  ]);
  expect(artifacts.videoPlan.shots[2]!.subtitle).toContain(`${volume} ml`);
  expect(artifacts.videoPlan.shots[2]!.subtitle).toContain("防烫");
  expect(artifacts.videoPlan.shots[2]!.subtitle).not.toContain("壁厚");
  expect(artifacts.videoPlan.shots[2]!.overlays?.map(item => item.field)).toEqual([
    "wall_thickness_mm", "bottom_thickness_mm", "handle", "lid",
  ]);
  expect(artifacts.videoPlan.geometric.computed_volume_ml).toBe(verification.annotations.geometric.computed_volume_ml);
  expect(artifacts.videoPlan.render_preview.kind).toBe("render-preview-note");
  expect(artifacts.videoPlan.bpm).toBe(120);
});

test("contract rejects newline injection and forma comments cannot escape", () => {
  const injected = cloneSample();
  injected.name = "办公杯\ncup_pwn = box(9, 9, 9)";
  expect(() => parseProductSpec(injected)).toThrow("禁止控制字符与换行");

  const crlf = cloneSample();
  crlf.positioning = "日常办公\r\n# injected";
  expect(() => parseProductSpec(crlf)).toThrow("禁止控制字符与换行");

  const spec = parseProductSpec(sample);
  const verification = verifyProductSpec(spec);
  const bypassed = { ...spec, name: "办公杯\ncup_pwn = box(9, 9, 9)\r#" };
  const forma = generateCupForma(bypassed, verification);
  expect(forma.split("\n").some(line => line.startsWith("cup_pwn"))).toBe(false);
  expect(forma).toContain("# product-spec@1 办公杯 cup_pwn = box(9, 9, 9) #");
  expect(forma).not.toContain("\ncup_pwn");
});

test("noncompliant cup parameters are rejected by deterministic physics checks", () => {
  const thin = cloneSample();
  thin.wall_thickness_mm = 1.2;
  expect(evaluateProductSpec(thin).verification.checks.find(item => item.id === "min-wall-thickness")?.passed).toBe(false);

  const drift = cloneSample();
  drift.target_volume_ml = 180;
  expect(evaluateProductSpec(drift).verification.checks.find(item => item.id === "volume-tolerance")?.passed).toBe(false);

  const tippy = cloneSample();
  tippy.height_mm = 180;
  tippy.bottom_diameter_mm = 60;
  expect(evaluateProductSpec(tippy).verification.checks.find(item => item.id === "tip-stability-height")?.passed).toBe(false);

  const tightHandle = cloneSample();
  tightHandle.handle.clearance_height_mm = 12;
  expect(evaluateProductSpec(tightHandle).verification.checks.find(item => item.id === "handle-clearance-height")?.passed).toBe(false);

  const crashingLid = cloneSample();
  crashingLid.lid.fit_clearance_mm = -0.4;
  const lidCheck = evaluateProductSpec(crashingLid).verification.checks.find(item => item.id === "lid-fit-clearance");
  expect(lidCheck?.passed).toBe(false);
  expect(lidCheck?.message).toContain("穿模");
});

test("spec sheet SVG is escaped, sanitized and free of script payloads", () => {
  const poisoned = cloneSample();
  poisoned.name = `<script>alert(1)</script>杯`;
  poisoned.selling_points = [`A&B <Lab>`, "宽把手净空方便握持", "带盖减少工位落尘"];
  const artifacts = buildProductArtifacts(poisoned);
  expect(artifacts.specSheetSvg).not.toContain("<script>");
  expect(artifacts.specSheetSvg).toContain("&lt;script&gt;");
  expect(artifacts.specSheetSvg).toContain("A&amp;B &lt;Lab&gt;");
  expect(inspectSvg(artifacts.specSheetSvg).ok).toBe(true);
  expect(sanitizeSvg(artifacts.specSheetSvg)).toContain("viewBox=\"0 0 1280 900\"");
  expect(() => sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><script>alert(1)</script></svg>`)).toThrow();
});

test("CLI skip-3d writes a delivery pack and rejects path traversal", async () => {
  const dir = testDir("product-spec");
  const outRel = resolve(dir, "delivery");
  const ok = await runCli([
    "--input", "docs/examples/cup-product-spec.json",
    "--out-dir", outRel,
    "--skip-3d",
  ]);
  expect(ok.exitCode).toBe(0);
  for (const name of ["product.forma", "spec-sheet.svg", "blueprint.svg", "video-plan.json", "receipt.json"]) {
    expect(existsSync(resolve(outRel, name))).toBe(true);
  }
  const receipt = JSON.parse(readFileSync(resolve(outRel, "receipt.json"), "utf8"));
  expect(receipt.ok).toBe(true);
  expect(receipt.forma_3d.status).toBe("skipped");
  expect(receipt.verification.passed).toBe(true);
  const svg = readFileSync(resolve(outRel, "spec-sheet.svg"), "utf8");
  expect(sanitizeSvg(svg)).toContain("product-spec@1");
  const plan = JSON.parse(readFileSync(resolve(outRel, "video-plan.json"), "utf8"));
  expect(plan.geometric.computed_volume_ml).toBe(receipt.homologous.computed_volume_ml);

  const escaped = await runCli([
    "--input", "docs/examples/cup-product-spec.json",
    "--out-dir", "../outside-product-spec",
    "--skip-3d",
  ]);
  expect(escaped.exitCode).not.toBe(0);
  expect(escaped.stderr).toContain("当前工作目录内");

  const linkDir = testDir("product-spec-link");
  mkdirSync(linkDir, { recursive: true });
  const outside = resolve(tmpdir(), `forma-product-spec-outside-${Date.now()}`);
  mkdirSync(outside, { recursive: true });
  const linkPath = resolve(linkDir, "escape-out");
  symlinkSync(outside, linkPath);
  const linked = await runCli([
    "--input", "docs/examples/cup-product-spec.json",
    "--out-dir", linkPath,
    "--skip-3d",
  ]);
  expect(linked.exitCode).not.toBe(0);
  expect(linked.stderr).toContain("当前工作目录内");
  expect(existsSync(resolve(outside, "product.forma"))).toBe(false);

  const badDir = testDir("product-spec-bad");
  mkdirSync(badDir, { recursive: true });
  const badInput = resolve(badDir, "thin.json");
  const thin = cloneSample();
  thin.wall_thickness_mm = 1.1;
  writeFileSync(badInput, JSON.stringify(thin));
  const rejected = await runCli([
    "--input", badInput,
    "--out-dir", resolve(badDir, "out"),
    "--skip-3d",
  ]);
  expect(rejected.exitCode).not.toBe(0);
  expect(rejected.stderr).toContain("未通过物理校验");
});
