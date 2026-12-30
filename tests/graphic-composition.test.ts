import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { capabilityContractsSchema } from "../shared/capability-match";
import { searchResources } from "../scripts/ai-search.mjs";
import {
  DEFAULT_MOTION_BPM,
  MAX_MOTION_BPM,
  MIN_MOTION_BPM,
  beatDurationSec,
} from "../shared/beat-grid.ts";
import {
  COMPOSITION_LIMITS,
  assignTextSlots,
  gradationSeries,
  gridStagger,
  inspectSvg,
  mirrorSymmetry,
  modularGridSubdivide,
  mondrianSplit,
  pickContrastingInk,
  polarArray,
  renderCompositionSvg,
  sanitizeSvg,
  truchetTile,
} from "../shared/vector-design-unit/index.ts";
import type { CompositionCell } from "../shared/vector-design-unit/index.ts";
import manifest from "../shared/capabilities/forma-graphic-composition.json";

const root = resolve(import.meta.dir, "..");
const canvas = { width: 1280, height: 720, seed: 42 };
const safe = { x: 280, y: 180, w: 720, h: 360 };

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function overlapsInterior(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  const eps = 1e-3;
  return a.x < b.x + b.w - eps && a.x + a.w > b.x + eps && a.y < b.y + b.h - eps && a.y + a.h > b.y + eps;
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
  expect(() => gridStagger(0, 0, 0)).toThrow(/BPM/);
  expect(() => gridStagger(0, 0, Number.NaN)).toThrow(/BPM/);
  expect(() => gridStagger(0, 0, 39)).toThrow(/BPM/);
  expect(() => gridStagger(0, 0, 241)).toThrow(/BPM/);
  expect(() => gridStagger(0, 0, 401)).toThrow(/BPM/);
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

test("mondrianSplit without a reserved zone splits the whole canvas", () => {
  const whole = mondrianSplit({ ...canvas, textSafeZone: null, accentBudget: 3, maxCells: 16 });
  expect(whole.textSafeZone).toBeNull();
  expect(whole.cells.some(cell => cell.role === "text-safe")).toBe(false);
  const covered = whole.cells.reduce((sum, cell) => sum + cell.w * cell.h, 0);
  expect(covered).toBeGreaterThan(canvas.width * canvas.height * 0.98);
  const legacy = mondrianSplit({ ...canvas, textSafeZone: safe, accentBudget: 3 });
  expect(legacy.textSafeZone).toEqual(safe);
  expect(legacy.cells.some(cell => cell.role === "text-safe")).toBe(true);
  const omitted = mondrianSplit({ ...canvas, accentBudget: 3 });
  expect(omitted.textSafeZone).toBeTruthy();
  expect(omitted.cells.some(cell => cell.role === "text-safe")).toBe(true);
});

test("assignTextSlots places headline, metric, body and caption in strict reading order", () => {
  const grid = modularGridSubdivide({ ...canvas, grid: 3, mergeBudget: 0 });
  const specs = [
    { id: "title", role: "headline" as const, minWidth: 500, minHeight: 180, minFontPx: 28, preferredZone: { x: 0, y: 0, w: 1280, h: 240 } },
    { id: "kpi", role: "metric" as const, minWidth: 200, minHeight: 160, minFontPx: 24 },
    { id: "copy", role: "body" as const, minWidth: 280, minHeight: 160, minFontPx: 18 },
    { id: "note", role: "caption" as const, minWidth: 180, minHeight: 80, minFontPx: 14 },
  ];
  const zLayout = assignTextSlots(grid.cells, specs, { flow: "z", accentBudget: 2 });
  expect(zLayout.slots.map(slot => slot.role).sort()).toEqual(["body", "caption", "headline", "metric"]);
  expect(zLayout.slots.map(slot => slot.order)).toEqual([1, 2, 3, 4]);
  for (let index = 1; index < zLayout.slots.length; index += 1) {
    const prev = zLayout.slots[index - 1]!;
    const next = zLayout.slots[index]!;
    expect(prev.y < next.y - 1e-4 || (Math.abs(prev.y - next.y) < 1e-4 && prev.x < next.x)).toBe(true);
    expect(next.revealBeat).toBe(index);
    expect(next.revealSec).toBe(index * 0.5);
  }
  expect(zLayout.slots[0]?.revealBeat).toBe(0);
  expect(zLayout.slots[0]?.revealSec).toBe(0);
  const columnLayout = assignTextSlots(grid.cells, specs, { flow: "column", accentBudget: 2 });
  expect(columnLayout.slots.map(slot => slot.order)).toEqual([1, 2, 3, 4]);
  for (let index = 1; index < columnLayout.slots.length; index += 1) {
    const prev = columnLayout.slots[index - 1]!;
    const next = columnLayout.slots[index]!;
    expect(prev.x < next.x - 1e-4 || (Math.abs(prev.x - next.x) < 1e-4 && prev.y < next.y)).toBe(true);
  }
  const headline = zLayout.slots.find(slot => slot.role === "headline")!;
  expect(headline.w).toBeGreaterThanOrEqual(500);
  expect(headline.h).toBeGreaterThanOrEqual(180);
  expect(headline.cellIds.length).toBeGreaterThan(1);
});

test("assignTextSlots merges adjacent cells and rejects impossible slots without shrinking type", () => {
  const grid = modularGridSubdivide({ ...canvas, grid: 3, mergeBudget: 0 });
  const merged = assignTextSlots(grid.cells, [
    { id: "wide", role: "headline", minWidth: 800, minHeight: 200, minFontPx: 32 },
  ]);
  expect(merged.slots[0]?.w).toBeGreaterThanOrEqual(800);
  expect(merged.slots[0]?.cellIds.length).toBeGreaterThan(1);
  expect(() => assignTextSlots(grid.cells, [
    { id: "too-wide", role: "headline", minWidth: 2000, minHeight: 200, minFontPx: 32 },
  ])).toThrow(/不缩小字号/);
  expect(() => assignTextSlots(grid.cells, [
    { id: "tiny-type", role: "caption", minWidth: 80, minHeight: 40, minFontPx: 8 },
  ])).toThrow(/字号下限/);
});

test("assignTextSlots keeps accents outside text slots and reveals on the shared beat grid", () => {
  const split = mondrianSplit({ ...canvas, textSafeZone: null, accentBudget: 0, maxCells: 18, minCell: 48 });
  const layout = assignTextSlots(split.cells, [
    { id: "title", role: "headline", minWidth: 240, minHeight: 80, minFontPx: 28 },
    { id: "copy", role: "body", minWidth: 200, minHeight: 80, minFontPx: 18 },
    { id: "note", role: "caption", minWidth: 160, minHeight: 48, minFontPx: 14 },
  ], { bpm: 120, beatStep: 1, accentBudget: 3 });
  expect(COMPOSITION_LIMITS.minBpm).toBe(MIN_MOTION_BPM);
  expect(COMPOSITION_LIMITS.maxBpm).toBe(MAX_MOTION_BPM);
  expect(MIN_MOTION_BPM).toBe(40);
  expect(MAX_MOTION_BPM).toBe(240);
  expect(DEFAULT_MOTION_BPM).toBe(120);
  expect(beatDurationSec(120)).toBe(0.5);
  expect(layout.bpm).toBe(120);
  expect(layout.slots.map(slot => slot.revealSec)).toEqual(layout.slots.map((_, index) => index * 0.5));
  expect(layout.accentCount).toBeGreaterThan(0);
  expect(layout.accentCount).toBeLessThanOrEqual(3);
  for (const slot of layout.slots) {
    for (const other of layout.slots) {
      if (slot.id === other.id) continue;
      expect(overlapsInterior(slot, other)).toBe(false);
    }
    for (const cell of layout.cells.filter(item => item.role === "accent")) {
      expect(overlapsInterior(cell, slot)).toBe(false);
    }
  }
  expect(() => assignTextSlots(split.cells, [
    { id: "title", role: "headline", minWidth: 120, minHeight: 48 },
  ], { bpm: 39 })).toThrow(/BPM/);
  expect(() => assignTextSlots(split.cells, [
    { id: "title", role: "headline", minWidth: 120, minHeight: 48 },
  ], { bpm: 241 })).toThrow(/BPM/);
  expect(gridStagger(2, 1, 120, 0.25)).toBe(0.375);
  expect(gridStagger(1, 0, 40)).toBe(0.375);
});

test("renderCompositionSvg draws multi-cell textSlots and omits unused Truchet defs", () => {
  const grid = modularGridSubdivide({ ...canvas, grid: 3, mergeBudget: 0 });
  const layout = assignTextSlots(grid.cells, [
    { id: "title", role: "headline", minWidth: 500, minHeight: 180, minFontPx: 28 },
    { id: "kpi", role: "metric", minWidth: 200, minHeight: 160, minFontPx: 24 },
    { id: "copy", role: "body", minWidth: 280, minHeight: 160, minFontPx: 18 },
    { id: "note", role: "caption", minWidth: 180, minHeight: 80, minFontPx: 14 },
  ]);
  const svg = renderCompositionSvg({
    width: 1280,
    height: 720,
    cells: layout.cells,
    textSlots: layout.slots,
  });
  expect(svg).toContain('data-role="text-slot"');
  expect(svg).toContain('data-order="1"');
  expect(svg).not.toContain("truchet-arc-a");
  expect(inspectSvg(svg).ok).toBe(true);
  expect(sanitizeSvg(svg)).toBe(svg.endsWith("\n") ? svg : svg + "\n");
  const tiles = truchetTile({ width: 640, height: 640, cols: 4, rows: 4, seed: 9 });
  const tileSvg = renderCompositionSvg({ width: 640, height: 640, tiles: tiles.tiles });
  expect(tileSvg).not.toContain("truchet-arc-a");
  expect(tileSvg).not.toContain("<defs>");
  expect(inspectSvg(tileSvg).ok).toBe(true);
});

function compositionCell(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  role: CompositionCell["role"],
): CompositionCell {
  return {
    id,
    x,
    y,
    w,
    h,
    role,
    contrast: role === "accent" ? "high" : "low",
    depth: 0,
  };
}

test("pickContrastingInk chooses black or white from WCAG relative luminance", () => {
  for (const color of ["#000000", "#1B263B", "#C1121F", "#1D3557", "#000"]) {
    expect(pickContrastingInk(color)).toBe("#ffffff");
  }
  for (const color of ["#FFFFFF", "#F4D35E", "#E9C46A", "#F1FAEE", "#A8DADC", "#fff"]) {
    expect(pickContrastingInk(color)).toBe("#000000");
  }
  expect(pickContrastingInk("  #1b263b  ")).toBe("#ffffff");
  expect(pickContrastingInk("#FFF")).toBe("#000000");
  expect(() => pickContrastingInk("navy")).toThrow(/#RGB|#RRGGBB/);
  expect(() => pickContrastingInk("#12")).toThrow(/#RGB|#RRGGBB/);
});

test("assignTextSlots keeps default accent exclusion and can host text on accent cells", () => {
  const cells = [
    compositionCell("accent-a", 0, 0, 400, 200, "accent"),
    compositionCell("field-b", 400, 0, 400, 200, "field"),
    compositionCell("field-c", 0, 200, 800, 240, "field"),
    compositionCell("accent-d", 0, 440, 400, 280, "accent"),
    compositionCell("field-e", 400, 440, 400, 280, "field"),
  ];
  const headline = { id: "title", role: "headline" as const, minWidth: 300, minHeight: 80, minFontPx: 28 };
  const caption = { id: "note", role: "caption" as const, minWidth: 180, minHeight: 48, minFontPx: 14 };

  const reserved = assignTextSlots(cells, [headline, caption], { accentBudget: 2 });
  expect(reserved.slots.every(slot => slot.onAccent === false)).toBe(true);
  for (const slot of reserved.slots) {
    expect(slot.cellIds).not.toContain("accent-a");
    expect(slot.cellIds).not.toContain("accent-d");
    for (const accent of cells.filter(cell => cell.role === "accent")) {
      expect(overlapsInterior(slot, accent)).toBe(false);
    }
  }

  const hosted = assignTextSlots(cells, [
    { ...headline, preferAccent: true },
    caption,
  ], {
    allowAccent: true,
    accentBudget: 2,
    bpm: 120,
    beatStep: 1,
    cellFills: {
      "accent-a": "#1B263B",
      "accent-d": "#F4D35E",
      "field-b": "#F1FAEE",
      "field-c": "#F1FAEE",
      "field-e": "#F1FAEE",
    },
  });
  const title = hosted.slots.find(slot => slot.id === "title")!;
  expect(title.onAccent).toBe(true);
  expect(title.cellIds).toContain("accent-a");
  expect(title.ink).toBe("#ffffff");
  expect(title.minFontPx).toBeGreaterThanOrEqual(14);
  expect(hosted.slots.map(slot => slot.order)).toEqual([1, 2]);
  for (let index = 1; index < hosted.slots.length; index += 1) {
    const prev = hosted.slots[index - 1]!;
    const next = hosted.slots[index]!;
    expect(prev.y < next.y - 1e-4 || (Math.abs(prev.y - next.y) < 1e-4 && prev.x < next.x)).toBe(true);
    expect(next.revealBeat).toBe(index);
    expect(next.revealSec).toBe(index * 0.5);
    expect(overlapsInterior(prev, next)).toBe(false);
  }
  expect(hosted.slots[0]?.revealBeat).toBe(0);
  expect(hosted.cells.some(cell => cell.role === "accent" && overlapsInterior(cell, title))).toBe(true);

  const bright = assignTextSlots(cells, [
    { id: "kpi", role: "metric", minWidth: 300, minHeight: 200, minFontPx: 24, preferAccent: true, preferredZone: { x: 0, y: 440, w: 400, h: 280 } },
  ], { accentFill: "#F4D35E", fieldFill: "#1D3557" });
  expect(bright.slots[0]?.onAccent).toBe(true);
  expect(bright.slots[0]?.ink).toBe("#000000");

  expect(() => assignTextSlots(cells, [
    { id: "tiny-type", role: "caption", minWidth: 80, minHeight: 40, minFontPx: 8, preferAccent: true },
  ], { allowAccent: true })).toThrow(/字号下限/);
});

test("assignTextSlots never merges accent cells with field cells", () => {
  const mixed = [
    compositionCell("accent-a", 0, 0, 200, 200, "accent"),
    compositionCell("field-b", 200, 0, 200, 200, "field"),
    compositionCell("field-c", 0, 200, 200, 200, "field"),
  ];
  expect(() => assignTextSlots(mixed, [
    { id: "wide", role: "headline", minWidth: 350, minHeight: 180, minFontPx: 28 },
  ], { allowAccent: true })).toThrow(/不缩小字号/);

  const accents = [
    compositionCell("accent-a", 0, 0, 200, 200, "accent"),
    compositionCell("accent-b", 200, 0, 200, 200, "accent"),
    compositionCell("field-c", 0, 200, 200, 200, "field"),
  ];
  const merged = assignTextSlots(accents, [
    { id: "wide", role: "headline", minWidth: 350, minHeight: 180, minFontPx: 28, preferAccent: true },
  ], { accentColors: ["#1D3557", "#1D3557"] });
  expect(merged.slots[0]?.onAccent).toBe(true);
  expect(merged.slots[0]?.cellIds.sort()).toEqual(["accent-a", "accent-b"]);
  expect(merged.slots[0]?.w).toBeGreaterThanOrEqual(350);
  expect(merged.slots[0]?.ink).toBe("#ffffff");
});

test("renderCompositionSvg draws accent-hosted labels with contrasting ink", () => {
  const cells = [
    compositionCell("accent-a", 0, 0, 640, 360, "accent"),
    compositionCell("field-b", 640, 0, 640, 360, "field"),
    compositionCell("field-c", 0, 360, 1280, 360, "field"),
  ];
  const dark = assignTextSlots(cells, [
    { id: "title", role: "headline", minWidth: 400, minHeight: 160, minFontPx: 28, preferAccent: true },
  ], { accentFill: "#1B263B", fieldFill: "#F1FAEE" });
  const darkSvg = renderCompositionSvg({
    width: 1280,
    height: 720,
    cells: dark.cells,
    textSlots: dark.slots,
    fills: { accent: "#1B263B", field: "#F1FAEE" },
    cellFills: { "accent-a": "#1B263B" },
  });
  expect(dark.slots[0]?.onAccent).toBe(true);
  expect(dark.slots[0]?.ink).toBe("#ffffff");
  expect(darkSvg).toContain('data-role="text-slot-label"');
  expect(darkSvg).toContain('fill="#ffffff"');
  expect(inspectSvg(darkSvg).ok).toBe(true);
  expect(sanitizeSvg(darkSvg)).toBe(darkSvg.endsWith("\n") ? darkSvg : darkSvg + "\n");

  const bright = assignTextSlots(cells, [
    { id: "title", role: "headline", minWidth: 400, minHeight: 160, minFontPx: 28, preferAccent: true },
  ], { accentFill: "#F4D35E" });
  const brightSvg = renderCompositionSvg({
    width: 1280,
    height: 720,
    cells: bright.cells,
    textSlots: bright.slots,
    fills: { accent: "#1B263B", field: "#1D3557" },
    cellFills: { "accent-a": "#F4D35E" },
  });
  expect(bright.slots[0]?.ink).toBe("#000000");
  expect(brightSvg).toContain('fill="#F4D35E"');
  expect(brightSvg).toContain('fill="#000000"');
  expect(inspectSvg(brightSvg).ok).toBe(true);
  expect(sanitizeSvg(brightSvg)).toBe(brightSvg.endsWith("\n") ? brightSvg : brightSvg + "\n");
});

test("lookupCellFill ignores prototype keys and leftover accents deduct hosted slots", () => {
  const polluted = Object.create({ "accent-a": "#1B263B" }) as Record<string, string>;
  const cells = [
    compositionCell("accent-a", 0, 0, 400, 200, "accent"),
    compositionCell("field-b", 400, 0, 400, 200, "field"),
    compositionCell("field-c", 0, 200, 800, 240, "field"),
    compositionCell("accent-d", 0, 440, 400, 280, "accent"),
    compositionCell("field-e", 400, 440, 400, 280, "field"),
  ];
  const hosted = assignTextSlots(cells, [
    { id: "title", role: "headline", minWidth: 300, minHeight: 80, minFontPx: 28, preferAccent: true },
  ], { allowAccent: true, accentBudget: 2, cellFills: polluted, accentFill: "#F4D35E" });
  expect(hosted.slots[0]?.onAccent).toBe(true);
  expect(hosted.slots[0]?.ink).toBe("#000000");
  expect(hosted.accentCount).toBeLessThanOrEqual(2);
});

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
  expect(guide).toContain("pickContrastingInk");
  expect(guide).toContain("allowAccent");
  expect(guide).toContain("#000000");
  expect(guide).toContain("#ffffff");
});
