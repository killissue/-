import { sanitizeSvg } from "./sanitize.ts";

/** Hard caps shared by every composition operator. */
export const COMPOSITION_LIMITS = {
  maxCells: 144,
  maxNodes: 400,
  maxDepth: 6,
  minBpm: 1,
  maxBpm: 400,
} as const;

export type CompositionRect = { x: number; y: number; w: number; h: number };

export type CompositionCellRole = "text-safe" | "accent" | "field" | "merged" | "unit";

export type CompositionCell = CompositionRect & {
  id: string;
  role: CompositionCellRole;
  contrast: "low" | "mid" | "high";
  depth: number;
  clipPath?: { id: string; x: number; y: number; w: number; h: number; d: string };
};

export type MondrianSplitOptions = {
  width: number;
  height: number;
  seed: number;
  textSafeZone?: CompositionRect;
  accentBudget?: number;
  maxDepth?: number;
  maxCells?: number;
  minCell?: number;
};

export type MondrianSplitResult = {
  seed: number;
  width: number;
  height: number;
  textSafeZone: CompositionRect;
  cells: CompositionCell[];
  accentCount: number;
};

export type ModularGridSubdivideOptions = {
  width: number;
  height: number;
  seed: number;
  grid?: 1 | 2 | 3;
  mergeBudget?: number;
  textSafeZone?: CompositionRect;
};

export type ModularGridResult = {
  seed: number;
  width: number;
  height: number;
  grid: 1 | 2 | 3;
  cells: CompositionCell[];
};

export type PolarArrayOptions = {
  cx: number;
  cy: number;
  count: number;
  radius: number;
  startAngle?: number;
  sweep?: number;
  rotateToCenter?: boolean;
};

export type PolarArrayItem = {
  index: number;
  x: number;
  y: number;
  angle: number;
  transform: string;
};

export type MirrorAxis = "vertical" | "horizontal" | "both" | "diagonal";

export type MirrorItem = { x: number; y: number; w?: number; h?: number };

export type MirrorSymmetryOptions = {
  items: MirrorItem[];
  axis: MirrorAxis;
  width: number;
  height: number;
  origin?: { x: number; y: number };
};

export type MirrorCopy = MirrorItem & {
  sourceIndex: number;
  copy: "source" | "vertical" | "horizontal" | "both" | "diagonal";
};

export type GradationSeriesOptions = {
  count: number;
  from: { x: number; y: number; size: number; rotation?: number };
  to: { x: number; y: number; size: number; rotation?: number };
};

export type GradationStep = {
  index: number;
  t: number;
  x: number;
  y: number;
  size: number;
  rotation: number;
};

export type TruchetTileOptions = {
  width: number;
  height: number;
  cols: number;
  rows: number;
  seed: number;
};

export type TruchetArc = { cx: number; cy: number; r: number; start: number; end: number };

export type TruchetTile = {
  row: number;
  col: number;
  x: number;
  y: number;
  size: number;
  orientation: 0 | 1;
  arcs: [TruchetArc, TruchetArc];
};

export type TruchetTileResult = {
  seed: number;
  width: number;
  height: number;
  cols: number;
  rows: number;
  tiles: TruchetTile[];
};

export type CompositionSvgInput = {
  width: number;
  height: number;
  cells?: CompositionCell[];
  tiles?: TruchetTile[];
  polar?: PolarArrayItem[];
  fills?: Partial<Record<CompositionCellRole | "tile" | "polar", string>>;
};

const DEFAULT_ACCENT_BUDGET = 3;
const DEFAULT_MAX_DEPTH = 4;
const DEFAULT_MAX_CELLS = 24;
const DEFAULT_MIN_CELL = 24;

function fail(message: string): never {
  throw new Error(message);
}

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) fail(`${name} 必须是有限数字`);
}

function assertPositive(name: string, value: number): void {
  assertFinite(name, value);
  if (value <= 0) fail(`${name} 必须大于 0`);
}

function assertSeed(seed: number): void {
  if (!Number.isInteger(seed)) fail("seed 必须是整数，以保证预览与成片逐帧一致");
}

function assertCanvas(width: number, height: number): void {
  assertPositive("width", width);
  assertPositive("height", height);
  if (width > 8192 || height > 8192) fail("画幅边长超过 8192 上限");
}

function round(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function rect(x: number, y: number, w: number, h: number): CompositionRect {
  return { x: round(x), y: round(y), w: round(w), h: round(h) };
}

function containsRect(outer: CompositionRect, inner: CompositionRect): boolean {
  return inner.x >= outer.x - 1e-6
    && inner.y >= outer.y - 1e-6
    && inner.x + inner.w <= outer.x + outer.w + 1e-6
    && inner.y + inner.h <= outer.y + outer.h + 1e-6;
}

function overlaps(a: CompositionRect, b: CompositionRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function defaultTextSafeZone(width: number, height: number): CompositionRect {
  const insetX = Math.max(24, width * 0.16);
  const insetY = Math.max(24, height * 0.2);
  return rect(insetX, insetY, Math.max(8, width - insetX * 2), Math.max(8, height - insetY * 2));
}

function resolveSafeZone(width: number, height: number, zone?: CompositionRect): CompositionRect {
  const canvas = rect(0, 0, width, height);
  const resolved = zone ? rect(zone.x, zone.y, zone.w, zone.h) : defaultTextSafeZone(width, height);
  assertPositive("textSafeZone.w", resolved.w);
  assertPositive("textSafeZone.h", resolved.h);
  if (!containsRect(canvas, resolved)) fail("textSafeZone 必须完全落在画幅内");
  return resolved;
}

function resolveCellBudget(maxCells: number | undefined, fallback: number): number {
  const value = maxCells ?? fallback;
  if (!Number.isInteger(value) || value < 1) fail("maxCells 必须是正整数");
  if (value > COMPOSITION_LIMITS.maxCells) fail(`单元格数量超过上限 ${COMPOSITION_LIMITS.maxCells}`);
  return value;
}

function resolveDepth(maxDepth: number | undefined): number {
  const value = maxDepth ?? DEFAULT_MAX_DEPTH;
  if (!Number.isInteger(value) || value < 0) fail("maxDepth 必须是非负整数");
  if (value > COMPOSITION_LIMITS.maxDepth) fail(`递归深度超过上限 ${COMPOSITION_LIMITS.maxDepth}`);
  return value;
}

function assertNodeBudget(count: number): void {
  if (count > COMPOSITION_LIMITS.maxNodes) fail(`生成节点数超过上限 ${COMPOSITION_LIMITS.maxNodes}`);
}

/** Deterministic mulberry32 PRNG. Same seed always yields the same sequence. */
export function createCompositionRng(seed: number): () => number {
  assertSeed(seed);
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let next = Math.imul(state ^ (state >>> 15), 1 | state);
    next ^= next + Math.imul(next ^ (next >>> 7), 61 | next);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

function remainingBands(width: number, height: number, zone: CompositionRect): CompositionRect[] {
  const bands: CompositionRect[] = [];
  if (zone.y > 0) bands.push(rect(0, 0, width, zone.y));
  const bottom = zone.y + zone.h;
  if (bottom < height) bands.push(rect(0, bottom, width, height - bottom));
  if (zone.x > 0) bands.push(rect(0, zone.y, zone.x, zone.h));
  const right = zone.x + zone.w;
  if (right < width) bands.push(rect(right, zone.y, width - right, zone.h));
  return bands.filter(band => band.w > 0 && band.h > 0);
}

function canSplit(cell: CompositionRect, minCell: number): boolean {
  return cell.w >= minCell * 2 || cell.h >= minCell * 2;
}

function splitOnce(cell: CompositionRect, rng: () => number, minCell: number): [CompositionRect, CompositionRect] | undefined {
  const verticalOk = cell.w >= minCell * 2;
  const horizontalOk = cell.h >= minCell * 2;
  if (!verticalOk && !horizontalOk) return undefined;
  const preferVertical = cell.w === cell.h ? rng() >= 0.5 : cell.w > cell.h;
  const vertical = verticalOk && (!horizontalOk || (preferVertical ? rng() > 0.28 : rng() > 0.72));
  const span = vertical ? cell.w : cell.h;
  const minRatio = minCell / span;
  const lo = Math.max(0.32, minRatio);
  const hi = Math.min(0.68, 1 - minRatio);
  if (hi <= lo) return undefined;
  const ratio = lo + rng() * (hi - lo);
  if (vertical) {
    const cut = round(cell.w * ratio);
    if (cut < minCell || cell.w - cut < minCell) return undefined;
    return [rect(cell.x, cell.y, cut, cell.h), rect(cell.x + cut, cell.y, cell.w - cut, cell.h)];
  }
  const cut = round(cell.h * ratio);
  if (cut < minCell || cell.h - cut < minCell) return undefined;
  return [rect(cell.x, cell.y, cell.w, cut), rect(cell.x, cell.y + cut, cell.w, cell.h - cut)];
}

function bspSplit(
  roots: CompositionRect[],
  rng: () => number,
  maxDepth: number,
  maxCells: number,
  minCell: number,
): Array<CompositionRect & { depth: number }> {
  const leaves: Array<CompositionRect & { depth: number }> = [];
  const queue: Array<CompositionRect & { depth: number }> = roots.map(item => ({ ...item, depth: 0 }));
  while (queue.length) {
    const current = queue.shift()!;
    const remainingSlots = maxCells - leaves.length - queue.length;
    const shouldSplit = current.depth < maxDepth
      && remainingSlots > 1
      && canSplit(current, minCell)
      && (current.depth === 0 || rng() > 0.22);
    const parts = shouldSplit ? splitOnce(current, rng, minCell) : undefined;
    if (!parts) {
      leaves.push(current);
      continue;
    }
    queue.push({ ...parts[0], depth: current.depth + 1 }, { ...parts[1], depth: current.depth + 1 });
  }
  return leaves;
}

function clipMeta(id: string, cell: CompositionRect): NonNullable<CompositionCell["clipPath"]> {
  return {
    id,
    x: cell.x,
    y: cell.y,
    w: cell.w,
    h: cell.h,
    d: `M${cell.x} ${cell.y}h${cell.w}v${cell.h}h${round(-cell.w)}z`,
  };
}

/**
 * Deterministic asymmetric orthogonal canvas split.
 * The text-safe zone is reserved first and never receives an accent fill.
 */
export function mondrianSplit(options: MondrianSplitOptions): MondrianSplitResult {
  assertCanvas(options.width, options.height);
  assertSeed(options.seed);
  const maxDepth = resolveDepth(options.maxDepth);
  const maxCells = resolveCellBudget(options.maxCells, DEFAULT_MAX_CELLS);
  const accentBudget = options.accentBudget ?? DEFAULT_ACCENT_BUDGET;
  if (!Number.isInteger(accentBudget) || accentBudget < 0) fail("accentBudget 必须是非负整数");
  if (accentBudget > COMPOSITION_LIMITS.maxCells) fail(`强调色块数量超过上限 ${COMPOSITION_LIMITS.maxCells}`);
  const minCell = options.minCell ?? DEFAULT_MIN_CELL;
  assertPositive("minCell", minCell);
  const textSafeZone = resolveSafeZone(options.width, options.height, options.textSafeZone);
  const rng = createCompositionRng(options.seed);
  const fieldBudget = Math.max(1, maxCells - 1);
  const leaves = bspSplit(
    remainingBands(options.width, options.height, textSafeZone),
    rng,
    maxDepth,
    fieldBudget,
    minCell,
  );
  const ranked = leaves
    .map((cell, index) => ({ cell, index, score: rng() }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const accentIds = new Set(ranked.slice(0, Math.min(accentBudget, ranked.length)).map(item => item.index));
  const cells: CompositionCell[] = [
    {
      id: "text-safe",
      ...textSafeZone,
      role: "text-safe",
      contrast: "low",
      depth: 0,
      clipPath: clipMeta("clip-text-safe", textSafeZone),
    },
    ...leaves.map((cell, index) => {
      const accent = accentIds.has(index);
      return {
        id: `field-${index}`,
        x: cell.x,
        y: cell.y,
        w: cell.w,
        h: cell.h,
        role: accent ? "accent" as const : "field" as const,
        contrast: accent ? "high" as const : "low" as const,
        depth: cell.depth,
        clipPath: clipMeta(`clip-field-${index}`, cell),
      };
    }),
  ];
  if (cells.length > maxCells) fail(`单元格数量超过本次上限 ${maxCells}`);
  assertNodeBudget(cells.length);
  for (const cell of cells) {
    if (cell.role !== "text-safe" && overlaps(cell, textSafeZone)) {
      fail("分割结果侵入文字安全区");
    }
  }
  return {
    seed: options.seed,
    width: options.width,
    height: options.height,
    textSafeZone,
    cells,
    accentCount: cells.filter(cell => cell.role === "accent").length,
  };
}

function unitCells(width: number, height: number, grid: 1 | 2 | 3): CompositionCell[] {
  const cellW = width / grid;
  const cellH = height / grid;
  const cells: CompositionCell[] = [];
  for (let row = 0; row < grid; row += 1) {
    for (let col = 0; col < grid; col += 1) {
      const box = rect(col * cellW, row * cellH, cellW, cellH);
      cells.push({
        id: `g${grid}-${row}-${col}`,
        ...box,
        role: "unit",
        contrast: "low",
        depth: 0,
        clipPath: clipMeta(`clip-g${grid}-${row}-${col}`, box),
      });
    }
  }
  return cells;
}

function canMerge(a: CompositionCell, b: CompositionCell): boolean {
  const sameRow = Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.h - b.h) < 1e-6;
  const sameCol = Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.w - b.w) < 1e-6;
  const adjacentH = sameRow && (Math.abs(a.x + a.w - b.x) < 1e-4 || Math.abs(b.x + b.w - a.x) < 1e-4);
  const adjacentV = sameCol && (Math.abs(a.y + a.h - b.y) < 1e-4 || Math.abs(b.y + b.h - a.y) < 1e-4);
  return adjacentH || adjacentV;
}

function mergeCells(a: CompositionCell, b: CompositionCell, id: string): CompositionCell {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const box = rect(x, y, Math.max(a.x + a.w, b.x + b.w) - x, Math.max(a.y + a.h, b.y + b.h) - y);
  return {
    id,
    ...box,
    role: "merged",
    contrast: "low",
    depth: Math.max(a.depth, b.depth) + 1,
    clipPath: clipMeta(`clip-${id}`, box),
  };
}

/** Deterministic 1x1 / 2x2 / 3x3 modular grid with optional adjacent merges. */
export function modularGridSubdivide(options: ModularGridSubdivideOptions): ModularGridResult {
  assertCanvas(options.width, options.height);
  assertSeed(options.seed);
  const grid = options.grid ?? 2;
  if (grid !== 1 && grid !== 2 && grid !== 3) fail("grid 只接受 1、2 或 3");
  const mergeBudget = options.mergeBudget ?? (grid === 1 ? 0 : 1);
  if (!Number.isInteger(mergeBudget) || mergeBudget < 0) fail("mergeBudget 必须是非负整数");
  if (mergeBudget > COMPOSITION_LIMITS.maxCells) fail(`合并次数超过上限 ${COMPOSITION_LIMITS.maxCells}`);
  const rng = createCompositionRng(options.seed);
  let cells = unitCells(options.width, options.height, grid);
  for (let step = 0; step < mergeBudget && cells.length > 1; step += 1) {
    const candidates: Array<[number, number]> = [];
    for (let i = 0; i < cells.length; i += 1) {
      for (let j = i + 1; j < cells.length; j += 1) {
        if (canMerge(cells[i]!, cells[j]!)) candidates.push([i, j]);
      }
    }
    if (!candidates.length) break;
    const pick = candidates[Math.floor(rng() * candidates.length)]!;
    const merged = mergeCells(cells[pick[0]]!, cells[pick[1]]!, `merge-${step}`);
    cells = cells.filter((_, index) => index !== pick[0] && index !== pick[1]);
    cells.push(merged);
  }
  if (options.textSafeZone) {
    const zone = resolveSafeZone(options.width, options.height, options.textSafeZone);
    cells = cells.map(cell => overlaps(cell, zone) ? { ...cell, contrast: "low" as const } : cell);
  }
  if (cells.length > COMPOSITION_LIMITS.maxCells) fail(`单元格数量超过上限 ${COMPOSITION_LIMITS.maxCells}`);
  assertNodeBudget(cells.length);
  cells.sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
  return { seed: options.seed, width: options.width, height: options.height, grid, cells };
}

/** Repeat a motif around a center. Angles are degrees, matching SVG rotate(). */
export function polarArray(options: PolarArrayOptions): PolarArrayItem[] {
  assertFinite("cx", options.cx);
  assertFinite("cy", options.cy);
  assertPositive("radius", options.radius);
  if (!Number.isInteger(options.count) || options.count < 1) fail("count 必须是正整数");
  if (options.count > COMPOSITION_LIMITS.maxCells) fail(`极坐标阵列数量超过上限 ${COMPOSITION_LIMITS.maxCells}`);
  const start = options.startAngle ?? 0;
  const sweep = options.sweep ?? 360;
  assertFinite("startAngle", start);
  assertFinite("sweep", sweep);
  if (sweep === 0) fail("sweep 不能为 0");
  const rotateToCenter = options.rotateToCenter ?? true;
  const items: PolarArrayItem[] = [];
  for (let index = 0; index < options.count; index += 1) {
    const angle = round(start + (sweep * index) / options.count);
    const radians = (angle * Math.PI) / 180;
    const x = round(options.cx + Math.cos(radians) * options.radius);
    const y = round(options.cy + Math.sin(radians) * options.radius);
    const rotation = rotateToCenter ? round(angle + 90) : 0;
    items.push({
      index,
      x,
      y,
      angle,
      transform: `translate(${x} ${y}) rotate(${rotation})`,
    });
  }
  assertNodeBudget(items.length);
  return items;
}

function mirrorPoint(item: MirrorItem, axis: MirrorCopy["copy"], origin: { x: number; y: number }): MirrorItem {
  if (axis === "source") return { ...item };
  if (axis === "vertical") return { ...item, x: round(origin.x * 2 - item.x - (item.w ?? 0)) };
  if (axis === "horizontal") return { ...item, y: round(origin.y * 2 - item.y - (item.h ?? 0)) };
  if (axis === "both") {
    const vertical = mirrorPoint(item, "vertical", origin);
    return mirrorPoint(vertical, "horizontal", origin);
  }
  const dx = item.x - origin.x;
  const dy = item.y - origin.y;
  return { ...item, x: round(origin.x + dy), y: round(origin.y + dx) };
}

/** Reflect items across vertical, horizontal, both, or diagonal axes. */
export function mirrorSymmetry(options: MirrorSymmetryOptions): MirrorCopy[] {
  assertCanvas(options.width, options.height);
  if (!Array.isArray(options.items) || options.items.length < 1) fail("items 不能为空");
  const origin = options.origin ?? { x: options.width / 2, y: options.height / 2 };
  assertFinite("origin.x", origin.x);
  assertFinite("origin.y", origin.y);
  const copies: MirrorCopy["copy"][] = options.axis === "both"
    ? ["source", "vertical", "horizontal", "both"]
    : ["source", options.axis];
  const result: MirrorCopy[] = [];
  options.items.forEach((item, sourceIndex) => {
    assertFinite("item.x", item.x);
    assertFinite("item.y", item.y);
    if (item.w !== undefined) assertFinite("item.w", item.w);
    if (item.h !== undefined) assertFinite("item.h", item.h);
    for (const copy of copies) {
      result.push({ ...mirrorPoint(item, copy, origin), sourceIndex, copy });
    }
  });
  if (result.length > COMPOSITION_LIMITS.maxCells) fail(`镜像结果超过上限 ${COMPOSITION_LIMITS.maxCells}`);
  assertNodeBudget(result.length);
  return result;
}

/** Linear size / position / rotation gradation between two keys. */
export function gradationSeries(options: GradationSeriesOptions): GradationStep[] {
  if (!Number.isInteger(options.count) || options.count < 2) fail("gradation count 至少为 2");
  if (options.count > COMPOSITION_LIMITS.maxCells) fail(`渐变级数超过上限 ${COMPOSITION_LIMITS.maxCells}`);
  const fromRotation = options.from.rotation ?? 0;
  const toRotation = options.to.rotation ?? 0;
  for (const [name, value] of [
    ["from.x", options.from.x], ["from.y", options.from.y], ["from.size", options.from.size],
    ["to.x", options.to.x], ["to.y", options.to.y], ["to.size", options.to.size],
    ["from.rotation", fromRotation], ["to.rotation", toRotation],
  ] as const) {
    assertFinite(name, value);
  }
  if (options.from.size <= 0 || options.to.size <= 0) fail("gradation size 必须大于 0");
  const steps: GradationStep[] = [];
  for (let index = 0; index < options.count; index += 1) {
    const t = options.count === 1 ? 0 : index / (options.count - 1);
    steps.push({
      index,
      t: round(t),
      x: round(options.from.x + (options.to.x - options.from.x) * t),
      y: round(options.from.y + (options.to.y - options.from.y) * t),
      size: round(options.from.size + (options.to.size - options.from.size) * t),
      rotation: round(fromRotation + (toRotation - fromRotation) * t),
    });
  }
  assertNodeBudget(steps.length);
  return steps;
}

function quarterArc(cx: number, cy: number, r: number, start: number, end: number): TruchetArc {
  return { cx: round(cx), cy: round(cy), r: round(r), start, end };
}

/** Seeded quarter-circle Truchet tiles that can join into continuous curves. */
export function truchetTile(options: TruchetTileOptions): TruchetTileResult {
  assertCanvas(options.width, options.height);
  assertSeed(options.seed);
  if (!Number.isInteger(options.cols) || options.cols < 1) fail("cols 必须是正整数");
  if (!Number.isInteger(options.rows) || options.rows < 1) fail("rows 必须是正整数");
  const count = options.cols * options.rows;
  if (count > COMPOSITION_LIMITS.maxCells) fail(`Truchet 单元格数量超过上限 ${COMPOSITION_LIMITS.maxCells}`);
  const tileW = options.width / options.cols;
  const tileH = options.height / options.rows;
  if (Math.abs(tileW - tileH) > 0.51) fail("Truchet 需要近似正方形单元格");
  const size = round(Math.min(tileW, tileH));
  const rng = createCompositionRng(options.seed);
  const tiles: TruchetTile[] = [];
  for (let row = 0; row < options.rows; row += 1) {
    for (let col = 0; col < options.cols; col += 1) {
      const x = round(col * tileW);
      const y = round(row * tileH);
      const orientation: 0 | 1 = rng() >= 0.5 ? 1 : 0;
      const r = size / 2;
      const arcs: [TruchetArc, TruchetArc] = orientation === 0
        ? [quarterArc(x, y, r, 0, 90), quarterArc(x + size, y + size, r, 180, 270)]
        : [quarterArc(x + size, y, r, 90, 180), quarterArc(x, y + size, r, 270, 360)];
      tiles.push({ row, col, x, y, size, orientation, arcs });
    }
  }
  assertNodeBudget(tiles.length);
  return {
    seed: options.seed,
    width: options.width,
    height: options.height,
    cols: options.cols,
    rows: options.rows,
    tiles,
  };
}

/**
 * Diagonal wave stagger. Independent of any other BPM helper so concurrent
 * rhythm work can land beside this optional timing function.
 */
export function gridStagger(row: number, col: number, bpm = 120, stepBeats = 0.25): number {
  if (!Number.isInteger(row) || row < 0) fail("row 必须是非负整数");
  if (!Number.isInteger(col) || col < 0) fail("col 必须是非负整数");
  if (!Number.isFinite(bpm) || bpm < COMPOSITION_LIMITS.minBpm || bpm > COMPOSITION_LIMITS.maxBpm) {
    fail(`bpm 必须在 ${COMPOSITION_LIMITS.minBpm}..${COMPOSITION_LIMITS.maxBpm} 之间`);
  }
  if (!Number.isFinite(stepBeats) || stepBeats <= 0 || stepBeats > 8) fail("stepBeats 必须在 0 到 8 之间");
  return round((row + col) * stepBeats * (60 / bpm));
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function arcPath(arc: TruchetArc): string {
  const startRad = (arc.start * Math.PI) / 180;
  const endRad = (arc.end * Math.PI) / 180;
  const x1 = round(arc.cx + Math.cos(startRad) * arc.r);
  const y1 = round(arc.cy + Math.sin(startRad) * arc.r);
  const x2 = round(arc.cx + Math.cos(endRad) * arc.r);
  const y2 = round(arc.cy + Math.sin(endRad) * arc.r);
  return `M${x1} ${y1}A${arc.r} ${arc.r} 0 0 1 ${x2} ${y2}`;
}

/**
 * Build a sanitizer-safe SVG fragment from composition geometry.
 * Fills stay caller-owned; defaults are unpainted or currentColor.
 */
export function renderCompositionSvg(input: CompositionSvgInput): string {
  assertCanvas(input.width, input.height);
  const width = round(input.width);
  const height = round(input.height);
  const fills = input.fills ?? {};
  const defs: string[] = [];
  const body: string[] = [];
  let nodes = 1;

  if (input.cells?.length) {
    for (const cell of input.cells) {
      const clip = cell.clipPath ?? clipMeta(`clip-${cell.id}`, cell);
      defs.push(`<clipPath id="${escapeAttr(clip.id)}"><rect x="${clip.x}" y="${clip.y}" width="${clip.w}" height="${clip.h}"/></clipPath>`);
      const fill = fills[cell.role] ?? (cell.role === "text-safe" ? "none" : "currentColor");
      const opacity = cell.role === "text-safe" ? "0" : cell.contrast === "high" ? "0.88" : "0.18";
      body.push(`<rect data-role="${cell.role}" data-kind="${cell.contrast}" x="${cell.x}" y="${cell.y}" width="${cell.w}" height="${cell.h}" fill="${escapeAttr(fill)}" fill-opacity="${opacity}" clip-path="url(#${escapeAttr(clip.id)})"/>`);
      nodes += 3;
    }
  }

  if (input.tiles?.length) {
    defs.push(`<path id="truchet-arc-a" d="M0 0A1 1 0 0 1 1 1"/>`);
    nodes += 1;
    for (const tile of input.tiles) {
      for (const arc of tile.arcs) {
        body.push(`<path data-role="tile" d="${arcPath(arc)}" fill="none" stroke="${escapeAttr(fills.tile ?? "currentColor")}" stroke-width="2"/>`);
        nodes += 1;
      }
    }
  }

  if (input.polar?.length) {
    defs.push(`<circle id="polar-dot" cx="0" cy="0" r="6"/>`);
    nodes += 1;
    for (const item of input.polar) {
      body.push(`<use href="#polar-dot" transform="${escapeAttr(item.transform)}" fill="${escapeAttr(fills.polar ?? "currentColor")}"/>`);
      nodes += 1;
    }
  }

  assertNodeBudget(nodes);
  const defsBlock = defs.length ? `<defs>${defs.join("")}</defs>` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${defsBlock}${body.join("")}</svg>`;
  return sanitizeSvg(svg);
}
