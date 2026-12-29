import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { capabilityContractsSchema } from "../shared/capability-match";
import { searchResources } from "../scripts/ai-search.mjs";
import {
  COMPOSITION_LIMITS,
  gradationSeries,
  gridStagger,
  inspectSvg,
  mirrorSymmetry,
  modularGridSubdivide,
  mondrianSplit,
  polarArray,
  renderCompositionSvg,
  sanitizeSvg,
  truchetTile,
} from "../shared/vector-design-unit/index.ts";
import manifest from "../shared/capabilities/forma-graphic-composition.json";

const root = resolve(import.meta.dir, "..");
const canvas = { width: 1280, height: 720, seed: 42 };
const safe = { x: 280, y: 180, w: 720, h: 360 };

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

test("composition operators are deterministic for the same seed", () => {
  const splitA = mondrianSplit({ ...canvas, textSafeZone: safe, accentBudget: 3 });
  const splitB = mondrianSplit({ ...canvas, textSafeZone: safe, accentBudget: 3 });
  expect(JSON.stringify(splitA)).toBe(JSON.stringify(splitB));
  expect(JSON.stringify(modularGridSubdivide({ ...canvas, grid: 3, mergeBudget: 2 }))).toBe(
    JSON.stringify(modularGridSubdivide({ ...canvas, grid: 3, mergeBudget: 2 })),
  );
  expect(JSON.stringify(truchetTile({ width: 800, height: 800, cols: 8, rows: 8, seed: 42 }))).toBe(
    JSON.stringify(truchetTile({ width: 800, height: 800, cols: 8, rows: 8, seed: 42 })),
  );
  const other = mondrianSplit({ ...canvas, seed: 43, textSafeZone: safe, accentBudget: 3 });
  expect(JSON.stringify(other.cells)).not.toBe(JSON.stringify(splitA.cells));
});

test("mondrianSplit reserves the text-safe zone and keeps accents outside it", () => {
  const result = mondrianSplit({ ...canvas, textSafeZone: safe, accentBudget: 4, maxCells: 18 });
  const reserved = result.cells.find(cell => cell.role === "text-safe");
  expect(reserved).toMatchObject({ ...safe, contrast: "low" });
  expect(result.textSafeZone).toEqual(safe);
  expect(result.accentCount).toBeGreaterThan(0);
  expect(result.accentCount).toBeLessThanOrEqual(4);
  for (const cell of result.cells) {
    if (cell.role === "text-safe") continue;
    expect(overlaps(cell, safe)).toBe(false);
    if (cell.role === "accent") expect(cell.contrast).toBe("high");
  }
  const covered = result.cells.reduce((sum, cell) => sum + cell.w * cell.h, 0);
  expect(covered).toBeGreaterThan(canvas.width * canvas.height * 0.98);
});

test("hard caps reject excessive cells, depth, nodes and invalid bpm", () => {
  expect(() => mondrianSplit({ ...canvas, maxCells: COMPOSITION_LIMITS.maxCells + 1 })).toThrow(/上限/);
  expect(() => mondrianSplit({ ...canvas, maxDepth: COMPOSITION_LIMITS.maxDepth + 1 })).toThrow(/深度/);
  expect(() => polarArray({ cx: 100, cy: 100, count: COMPOSITION_LIMITS.maxCells + 1, radius: 40 })).toThrow(/上限/);
  expect(() => truchetTile({ width: 1300, height: 1300, cols: 13, rows: 13, seed: 1 })).toThrow(/上限/);
  expect(() => modularGridSubdivide({ ...canvas, grid: 4 as 3 })).toThrow(/grid/);
  expect(() => gridStagger(0, 0, 0)).toThrow(/bpm/);
  expect(() => gridStagger(0, 0, Number.NaN)).toThrow(/bpm/);
  expect(() => gridStagger(0, 0, 401)).toThrow(/bpm/);
  expect(() => gridStagger(-1, 0)).toThrow(/row/);
  expect(() => mondrianSplit({ ...canvas, seed: 1.5 })).toThrow(/seed/);
  expect(() => mondrianSplit({ ...canvas, textSafeZone: { x: 1200, y: 0, w: 200, h: 100 } })).toThrow(/textSafeZone/);
});

test("repeat, symmetry, gradation and stagger helpers stay within geometry contracts", () => {
  const polar = polarArray({ cx: 640, cy: 360, count: 8, radius: 180 });
  expect(polar).toHaveLength(8);
  expect(polar[0]?.transform).toContain("translate(");
  const mirrored = mirrorSymmetry({
    items: [{ x: 100, y: 80, w: 40, h: 20 }],
    axis: "both",
    width: 1280,
    height: 720,
  });
  expect(mirrored).toHaveLength(4);
  const series = gradationSeries({
    count: 5,
    from: { x: 40, y: 40, size: 12, rotation: 0 },
    to: { x: 200, y: 160, size: 48, rotation: 90 },
  });
  expect(series[0]).toMatchObject({ t: 0, size: 12 });
  expect(series[4]).toMatchObject({ t: 1, size: 48, rotation: 90 });
  expect(gridStagger(0, 0)).toBe(0);
  expect(gridStagger(1, 0)).toBe(gridStagger(0, 1));
  expect(gridStagger(2, 1, 120, 0.25)).toBe(0.375);
  const tiles = truchetTile({ width: 800, height: 800, cols: 4, rows: 4, seed: 7 });
  expect(tiles.tiles).toHaveLength(16);
  expect(tiles.tiles.every(tile => tile.arcs.length === 2)).toBe(true);
  const grid = modularGridSubdivide({ ...canvas, grid: 2, mergeBudget: 1, textSafeZone: safe });
  expect(grid.cells.length).toBeGreaterThan(0);
  expect(grid.cells.every(cell => cell.clipPath?.d.startsWith("M"))).toBe(true);
});

test("generated SVG fragments pass sanitizeSvg with defs and no unsafe attributes", () => {
  const split = mondrianSplit({ ...canvas, textSafeZone: safe, accentBudget: 3 });
  const grid = modularGridSubdivide({ ...canvas, grid: 3, mergeBudget: 1 });
  const tiles = truchetTile({ width: 640, height: 640, cols: 4, rows: 4, seed: 9 });
  const polar = polarArray({ cx: 320, cy: 320, count: 6, radius: 140 });
  const fragments = [
    renderCompositionSvg({ width: 1280, height: 720, cells: split.cells }),
    renderCompositionSvg({ width: 1280, height: 720, cells: grid.cells }),
    renderCompositionSvg({ width: 640, height: 640, tiles: tiles.tiles, polar }),
  ];
  for (const svg of fragments) {
    expect(svg).toContain("<defs>");
    expect(inspectSvg(svg).ok).toBe(true);
    expect(sanitizeSvg(svg)).toBe(svg.endsWith("\n") ? svg : svg + "\n");
    expect(svg).not.toMatch(/\son[a-z]+=/i);
    expect(svg.replace('xmlns="http://www.w3.org/2000/svg"', "")).not.toMatch(/javascript:|https?:|file:/i);
    expect(svg).not.toContain("style=");
  }
  const again = renderCompositionSvg({ width: 1280, height: 720, cells: split.cells });
  expect(again).toBe(fragments[0]!);
});

test("capability card matches schema and listCapabilities finds forma-graphic-composition", async () => {
  expect(manifest.slug).toBe("forma-graphic-composition");
  expect(capabilityContractsSchema.parse(manifest.contracts).length).toBeGreaterThan(0);
  const app = await createApplication(root, testDir("graphic-composition"), true);
  try {
    const listed = (await app.call("listCapabilities", { query: "forma-graphic-composition" })).data as {
      capabilities: { slug: string; status: string; contracts?: unknown[] }[];
    };
    const row = listed.capabilities.find(item => item.slug === "forma-graphic-composition");
    expect(row).toBeTruthy();
    expect(row?.status).toBe("registered-manual");
    expect(row?.contracts?.length).toBe(manifest.contracts.length);
    const byTrigger = (await app.call("listCapabilities", { query: "平面构成" })).data as typeof listed;
    expect(byTrigger.capabilities.some(item => item.slug === "forma-graphic-composition")).toBe(true);
    const guides = (await app.call("listGuides", { query: "平面构成" })).data as { guides: { id: string }[] };
    expect(guides.guides.some(item => item.id === "scene/graphic-composition")).toBe(true);
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
}, 20000);

test("resources retrieval discovers the graphic composition guide", () => {
  const catalog = JSON.parse(readFileSync(resolve(root, "library/guides/design-assets/catalog.json"), "utf8")) as {
    resources: { id: string; title: string; summary: string; keywords: string[]; guide?: string }[];
  };
  const hits = searchResources(catalog.resources, "平面构成 文字安全区", 8);
  expect(hits.results.some((item: { id: string }) => item.id === "forma-graphic-composition")).toBe(true);
  const entry = catalog.resources.find(item => item.id === "forma-graphic-composition");
  expect(entry?.guide).toBe("/guides/scene/graphic-composition.md");
  const guide = readFileSync(resolve(root, "library/guides/scene/graphic-composition.md"), "utf8");
  expect(guide.startsWith("# 给低视觉镜头补平面构成")).toBe(true);
});
