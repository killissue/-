import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import { createApplication } from "../runtime/application";
import {
  blueprintMappedBoxes,
  buildProductArtifacts,
  isCssSafeHex,
  parseCssSafeHex,
  parseProductSpec,
  verifyProductSpec,
} from "../shared/product-spec/index.ts";
import { inspectSvg, sanitizeSvg } from "../shared/vector-design-unit/index.ts";
import { resolveProjectArtifactDir } from "../server/src/actions/lib/product-spec-workspace";

const root = resolve(import.meta.dir, "..");
const sample = JSON.parse(readFileSync(resolve(root, "docs/examples/cup-product-spec.json"), "utf8"));

function cloneSample() {
  return structuredClone(sample);
}

function svgBoxes(svg: string) {
  const view = svg.match(/viewBox="0 0 ([0-9.]+) ([0-9.]+)"/);
  const width = Number(view?.[1]);
  const height = Number(view?.[2]);
  const points: [number, number][] = [];
  for (const match of svg.matchAll(/\b(?:x|x1|x2|cx)="(-?[0-9.]+)"/g)) points.push([Number(match[1]), 0]);
  for (const match of svg.matchAll(/\b(?:y|y1|y2|cy)="(-?[0-9.]+)"/g)) points.push([0, Number(match[1])]);
  for (const match of svg.matchAll(/\bpoints="([^"]+)"/g)) {
    for (const pair of match[1]!.trim().split(/\s+/)) {
      const [x, y] = pair.split(",").map(Number);
      points.push([x!, y!]);
    }
  }
  return { width, height, points };
}

test("assembled and exploded blueprint frames keep parts, dimensions and callouts on canvas", () => {
  const spec = parseProductSpec(sample);
  const verification = verifyProductSpec(spec);
  const artifacts = buildProductArtifacts(spec);
  expect(inspectSvg(artifacts.blueprintSvg).ok).toBe(true);
  expect(artifacts.blueprintSvg).toContain("FIG. 01 装配");
  expect(artifacts.blueprintSvg).toContain("FIG. 02 爆炸");
  expect(artifacts.blueprintSvg).toContain("102 mm");
  const { width, height, points } = svgBoxes(artifacts.blueprintSvg);
  expect(width).toBe(1280);
  expect(height).toBe(900);
  for (const [x, y] of points) {
    if (x) expect(x).toBeGreaterThanOrEqual(0);
    if (x) expect(x).toBeLessThanOrEqual(width);
    if (y) expect(y).toBeGreaterThanOrEqual(0);
    if (y) expect(y).toBeLessThanOrEqual(height);
  }
  const mapped = blueprintMappedBoxes(spec, verification);
  expect(mapped.assembled.minX).toBeGreaterThanOrEqual(56);
  expect(mapped.assembled.maxX).toBeLessThanOrEqual(596);
  expect(mapped.assembled.minY).toBeGreaterThanOrEqual(168);
  expect(mapped.assembled.maxY).toBeLessThanOrEqual(788);
  expect(mapped.exploded.minX).toBeGreaterThanOrEqual(684);
  expect(mapped.exploded.maxX).toBeLessThanOrEqual(1224);
  expect(mapped.exploded.minY).toBeGreaterThanOrEqual(168);
  expect(mapped.exploded.maxY).toBeLessThanOrEqual(788);
  expect(mapped.exploded.maxY - mapped.exploded.minY).toBeGreaterThan(mapped.assembled.maxY - mapped.assembled.minY - 1);
});

test("product-spec color allowlist accepts hex and rejects injected CSS", () => {
  expect(isCssSafeHex("#9B2C2C")).toBe(true);
  expect(isCssSafeHex("#abc")).toBe(true);
  expect(parseCssSafeHex("#abc")).toBe("#AABBCC");
  for (const value of ["red", "rgb(1,2,3)", "#fff;}</style>", "url(#x)", "#gg0000", "#12345", "expression(alert(1))", "#fff\" onload=\"alert(1)"]) {
    expect(isCssSafeHex(value)).toBe(false);
    expect(() => parseCssSafeHex(value)).toThrow("CSS 安全");
  }
  const ok = cloneSample();
  ok.appearance.colors = { body: "#abc", handle: "#9B2C2C" };
  expect(parseProductSpec(ok).appearance.colors?.body).toBe("#abc");
  const painted = buildProductArtifacts(ok);
  expect(painted.specSheetSvg).toContain("#AABBCC");
  expect(painted.blueprintSvg).toContain("#9B2C2C");

  const injected = cloneSample();
  injected.appearance.colors = { body: "#fff\" onload=\"alert(1)" };
  expect(() => parseProductSpec(injected)).toThrow("CSS 安全");
  const named = cloneSample();
  named.appearance.colors = { accent: "url(javascript:alert(1))" };
  expect(() => parseProductSpec(named)).toThrow();
});

test("server actions save, compile and keep artifacts inside the project data directory", async () => {
  const dataDir = testDir("product-spec-actions");
  const app = await createApplication(root, dataDir, false);
  try {
    const project = (await app.call("createProject", { name: "杯子规格", goal: "工程底图", script: "" })).data as { id: number };
    const empty = (await app.call("getProductSpec", { project_id: project.id })).data as { revision: number; spec: unknown; artifacts: unknown };
    expect(empty).toMatchObject({ revision: 0, spec: null, artifacts: null });

    const saved = (await app.call("saveProductSpec", {
      project_id: project.id,
      expected_revision: 0,
      spec: sample,
    })).data as { revision: number; artifacts: { blueprint_svg: string; spec_sheet_svg: string } };
    expect(saved.revision).toBe(1);
    expect(sanitizeSvg(saved.artifacts.blueprint_svg)).toContain("cup-blueprint");
    expect(saved.artifacts.spec_sheet_svg).toContain("product-spec@1");

    const loaded = (await app.call("getProductSpec", { project_id: project.id })).data as typeof saved;
    expect(loaded.artifacts.blueprint_svg).toBe(saved.artifacts.blueprint_svg);

    const compiled = (await app.call("compileProductSpec", {
      project_id: project.id,
      expected_revision: 1,
    })).data as { revision: number; artifacts: { forma_3d?: { status: string } } };
    expect(compiled.revision).toBe(2);
    expect(compiled.artifacts.forma_3d?.status).toBe("skipped");

    const dir = resolveProjectArtifactDir(dataDir, project.id);
    expect(existsSync(resolve(dir, "blueprint.svg"))).toBe(true);
    expect(existsSync(resolve(dir, "spec-sheet.svg"))).toBe(true);
    expect(dir.startsWith(resolve(dataDir))).toBe(true);

    await expect(app.call("saveProductSpec", {
      project_id: project.id,
      expected_revision: 0,
      spec: sample,
    })).rejects.toThrow("新修订");

    const thin = cloneSample();
    thin.wall_thickness_mm = 1.1;
    const rejected = (await app.call("saveProductSpec", {
      project_id: project.id,
      expected_revision: 2,
      spec: thin,
    })).data as { artifacts: unknown; verification: { passed: boolean } };
    expect(rejected.verification.passed).toBe(false);
    expect(rejected.artifacts).toBeNull();
  } finally {
    app.raw.close();
  }
});

test("artifact workspace rejects symlink escape and source trees never import forma-3d", () => {
  const dataDir = testDir("product-spec-bound");
  mkdirSync(dataDir, { recursive: true });
  const outside = resolve(tmpdir(), `forma-product-spec-escape-${Date.now()}`);
  mkdirSync(outside, { recursive: true });
  mkdirSync(resolve(dataDir, "product-spec"), { recursive: true });
  symlinkSync(outside, resolve(dataDir, "product-spec", "9"));
  expect(() => resolveProjectArtifactDir(dataDir, 9)).toThrow("项目数据目录内");

  const roots = ["server", "client", "shared"];
  const hits: string[] = [];
  for (const folder of roots) {
    for (const file of new Bun.Glob(`${folder}/**/*.{ts,tsx,js,mjs}`).scanSync({ cwd: root })) {
      const text = readFileSync(resolve(root, file), "utf8");
      if (/from\s+["']forma-3d["']/.test(text) || /import\s*\(\s*["']forma-3d["']\s*\)/.test(text) || /require\(\s*["']forma-3d["']\s*\)/.test(text)) {
        hits.push(file);
      }
    }
  }
  expect(hits).toEqual([]);
  expect(readdirSync(resolve(root, "shared/product-spec")).sort()).toEqual([
    "blueprint.ts",
    "color.ts",
    "contract.ts",
    "cup-forma.ts",
    "index.ts",
    "record.ts",
    "spec-sheet.ts",
    "verify.ts",
    "video-plan.ts",
  ]);
});
