import {
  DEFAULT_MOTION_BPM,
  MAX_MOTION_BPM,
  MIN_MOTION_BPM,
  beatDurationSec,
  beatToSeconds,
  resolveMotionBpm,
} from "../beat-grid.ts";
import { HARD_TEXT_FLOOR_PX } from "./contract.ts";
import { sanitizeSvg } from "./sanitize.ts";
import { escapeXml } from "./text.ts";

/** Hard caps shared by every composition operator. BPM limits come from shared/beat-grid.ts. */
export const COMPOSITION_LIMITS = {
  maxCells: 144,
  maxNodes: 400,
  maxDepth: 6,
  minBpm: MIN_MOTION_BPM,
  maxBpm: MAX_MOTION_BPM,
  maxTextSlots: 6,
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
  /** Single-slot shorthand. Omit to keep the legacy default inset; pass `null` for whole-canvas split. */
  textSafeZone?: CompositionRect | null;
  accentBudget?: number;
  maxDepth?: number;
  maxCells?: number;
  minCell?: number;
};

export type MondrianSplitResult = {
  seed: number;
  width: number;
  height: number;
  textSafeZone: CompositionRect | null;
  cells: CompositionCell[];
  accentCount: number;
};

export type TextSlotRole = "headline" | "metric" | "body" | "caption" | "meta";

export type TextSlotSpec = {
  id: string;
  role: TextSlotRole;
  minWidth: number;
  minHeight: number;
  minFontPx?: number;
  priority?: number;
  preferredZone?: CompositionRect;
  /** When true, this slot may occupy an `accent` cell even if global `allowAccent` is omitted. */
  allowAccent?: boolean;
  /** Prefer an `accent` cell for this slot; implies accent placement is allowed. */
  preferAccent?: boolean;
};

export type AssignTextSlotsOptions = {
  flow?: "z" | "column";
  bpm?: number;
  beatStep?: number;
  accentBudget?: number;
  /** Default false: accent cells stay outside text slots unless a slot opts in. */
  allowAccent?: boolean;
  /** Per-cell fill colors keyed by cell id. */
  cellFills?: Record<string, string>;
  /** Accent fills keyed by cell id, or listed in accent-cell order. */
  accentColors?: Record<string, string> | string[];
  accentFill?: string;
  fieldFill?: string;
};

export type ContrastingInk = "#000000" | "#ffffff";

export type SharedAxisKind = "left" | "top" | "baseline" | "none";

export type SharedAxis = {
  kind: SharedAxisKind;
  value?: number;
};

export type AssignedTextSlot = CompositionRect & {
  id: string;
  role: TextSlotRole;
  order: number;
  cellIds: string[];
  minFontPx: number;
  sharedAxis: SharedAxis;
  revealBeat: number;
  revealSec: number;
  onAccent: boolean;
  ink?: ContrastingInk;
};

export type AssignTextSlotsResult = {
  flow: "z" | "column";
  bpm: number;
  beatStep: number;
  slots: AssignedTextSlot[];
  cells: CompositionCell[];
  sharedAxis: SharedAxis;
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
  textSlots?: AssignedTextSlot[];
  fills?: Partial<Record<CompositionCellRole | "tile" | "polar" | "text-slot", string>>;
  cellFills?: Record<string, string>;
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

/** Shared edges are allowed; only interior area counts as a collision. */
function overlapsInterior(a: CompositionRect, b: CompositionRect, eps = 1e-3): boolean {
  return a.x < b.x + b.w - eps && a.x + a.w > b.x + eps && a.y < b.y + b.h - eps && a.y + a.h > b.y + eps;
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
 * Passing `textSafeZone` keeps the legacy single-slot shorthand: that box is
 * reserved first and never receives an accent fill. Pass `null` to split the
 * whole canvas so `assignTextSlots` can place ordered multi-cell copy.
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
  const wholeCanvas = options.textSafeZone === null;
  const textSafeZone = wholeCanvas ? null : resolveSafeZone(options.width, options.height, options.textSafeZone ?? undefined);
  const rng = createCompositionRng(options.seed);
  const fieldBudget = wholeCanvas ? maxCells : Math.max(1, maxCells - 1);
  const leaves = bspSplit(
    wholeCanvas ? [rect(0, 0, options.width, options.height)] : remainingBands(options.width, options.height, textSafeZone!),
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
    ...(textSafeZone ? [{
      id: "text-safe",
      ...textSafeZone,
      role: "text-safe" as const,
      contrast: "low" as const,
      depth: 0,
      clipPath: clipMeta("clip-text-safe", textSafeZone),
    }] : []),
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
  if (textSafeZone) {
    for (const cell of cells) {
      if (cell.role !== "text-safe" && overlaps(cell, textSafeZone)) {
        fail("分割结果侵入文字安全区");
      }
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
  const cells: CompositionCell[] = [];
  for (let row = 0; row < grid; row += 1) {
    for (let col = 0; col < grid; col += 1) {
      const x = round((col * width) / grid);
      const y = round((row * height) / grid);
      const nextX = col === grid - 1 ? width : round(((col + 1) * width) / grid);
      const nextY = row === grid - 1 ? height : round(((row + 1) * height) / grid);
      const box = rect(x, y, nextX - x, nextY - y);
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

function isAccentCell(cell: Pick<CompositionCell, "role">): boolean {
  return cell.role === "accent";
}

function canMerge(a: CompositionCell, b: CompositionCell): boolean {
  if (isAccentCell(a) !== isAccentCell(b)) return false;
  const sameRow = Math.abs(a.y - b.y) < 1e-3 && Math.abs(a.h - b.h) < 1e-3;
  const sameCol = Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.w - b.w) < 1e-3;
  const adjacentH = sameRow && (Math.abs(a.x + a.w - b.x) < 1e-3 || Math.abs(b.x + b.w - a.x) < 1e-3);
  const adjacentV = sameCol && (Math.abs(a.y + a.h - b.y) < 1e-3 || Math.abs(b.y + b.h - a.y) < 1e-3);
  return adjacentH || adjacentV;
}

function mergeCells(a: CompositionCell, b: CompositionCell, id: string): CompositionCell {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const box = rect(x, y, Math.max(a.x + a.w, b.x + b.w) - x, Math.max(a.y + a.h, b.y + b.h) - y);
  const accent = isAccentCell(a) && isAccentCell(b);
  return {
    id,
    ...box,
    role: accent ? "accent" : "merged",
    contrast: accent ? "high" : "low",
    depth: Math.max(a.depth, b.depth) + 1,
    clipPath: clipMeta(`clip-${id}`, box),
  };
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

function parseHexRgb(hexColor: string): { r: number; g: number; b: number } {
  if (typeof hexColor !== "string") fail("色值须为 #RGB 或 #RRGGBB");
  const trimmed = hexColor.trim();
  if (!HEX_COLOR.test(trimmed)) fail("色值须为 #RGB 或 #RRGGBB");
  const raw = trimmed.slice(1);
  const full = raw.length === 3 ? raw.split("").map(ch => ch + ch).join("") : raw;
  return {
    r: Number.parseInt(full.slice(0, 2), 16),
    g: Number.parseInt(full.slice(2, 4), 16),
    b: Number.parseInt(full.slice(4, 6), 16),
  };
}

function linearizeSrgb(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hexColor: string): number {
  const { r, g, b } = parseHexRgb(hexColor);
  return 0.2126 * linearizeSrgb(r) + 0.7152 * linearizeSrgb(g) + 0.0722 * linearizeSrgb(b);
}

/**
 * Pick black or white ink for a fill using WCAG relative luminance.
 * Threshold L > 0.1791 prefers #000000; otherwise #ffffff.
 */
export function pickContrastingInk(hexColor: string): ContrastingInk {
  const luminance = relativeLuminance(hexColor);
  const contrastWhite = 1.05 / (luminance + 0.05);
  const contrastBlack = (luminance + 0.05) / 0.05;
  if (contrastBlack > contrastWhite || luminance > 0.1791) return "#000000";
  return "#ffffff";
}

function isHexColor(value: string | undefined): value is string {
  return typeof value === "string" && HEX_COLOR.test(value.trim());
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

const TEXT_SLOT_ROLES = new Set<TextSlotRole>(["headline", "metric", "body", "caption", "meta"]);
const DEFAULT_ROLE_PRIORITY: Record<TextSlotRole, number> = {
  headline: 50,
  metric: 40,
  body: 30,
  caption: 20,
  meta: 10,
};

type WorkingCell = CompositionCell & { sourceIds: string[] };

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-4;
}

function effectiveMinHeight(spec: TextSlotSpec): number {
  return Math.max(spec.minHeight, spec.minFontPx ?? 0);
}

function cellFitsSpec(cell: CompositionRect, spec: TextSlotSpec): boolean {
  return cell.w + 1e-6 >= spec.minWidth && cell.h + 1e-6 >= effectiveMinHeight(spec);
}

function overlapArea(a: CompositionRect, b: CompositionRect): number {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w);
  const btm = Math.min(a.y + a.h, b.y + b.h);
  return Math.max(0, r - x) * Math.max(0, btm - y);
}

function flowCompare(flow: "z" | "column", a: CompositionRect & { id?: string }, b: CompositionRect & { id?: string }): number {
  if (flow === "column") return a.x - b.x || a.y - b.y || (a.id ?? "").localeCompare(b.id ?? "");
  return a.y - b.y || a.x - b.x || (a.id ?? "").localeCompare(b.id ?? "");
}

function isReadingBefore(flow: "z" | "column", a: CompositionRect, b: CompositionRect): boolean {
  if (flow === "column") {
    if (a.x < b.x - 1e-4) return true;
    if (b.x < a.x - 1e-4) return false;
    return a.y < b.y - 1e-4;
  }
  if (a.y < b.y - 1e-4) return true;
  if (b.y < a.y - 1e-4) return false;
  return a.x < b.x - 1e-4;
}

function resolveSharedAxis(slots: CompositionRect[]): SharedAxis {
  if (!slots.length) return { kind: "none" };
  const left = slots[0]!.x;
  if (slots.every(slot => nearlyEqual(slot.x, left))) return { kind: "left", value: left };
  const top = slots[0]!.y;
  if (slots.every(slot => nearlyEqual(slot.y, top))) return { kind: "top", value: top };
  const baseline = slots[0]!.y + slots[0]!.h;
  if (slots.every(slot => nearlyEqual(slot.y + slot.h, baseline))) return { kind: "baseline", value: round(baseline) };
  return { kind: "none" };
}

function assertSlotSpec(spec: TextSlotSpec, index: number): void {
  if (!spec || typeof spec !== "object") fail(`文字槽 ${index} 无效`);
  if (typeof spec.id !== "string" || !spec.id.trim()) fail("文字槽 id 不能为空");
  if (!TEXT_SLOT_ROLES.has(spec.role)) fail(`文字槽 ${spec.id} 的 role 无效`);
  assertPositive(`${spec.id}.minWidth`, spec.minWidth);
  assertPositive(`${spec.id}.minHeight`, spec.minHeight);
  if (spec.minFontPx !== undefined) {
    assertPositive(`${spec.id}.minFontPx`, spec.minFontPx);
    if (spec.minFontPx < HARD_TEXT_FLOOR_PX) {
      fail(`文字槽 ${spec.id} 的 minFontPx 不能低于 ${HARD_TEXT_FLOOR_PX}px 字号下限`);
    }
  }
  if (spec.priority !== undefined && !Number.isFinite(spec.priority)) fail(`文字槽 ${spec.id} 的 priority 必须是有限数字`);
  if (spec.preferredZone) {
    assertFinite(`${spec.id}.preferredZone.x`, spec.preferredZone.x);
    assertFinite(`${spec.id}.preferredZone.y`, spec.preferredZone.y);
    assertPositive(`${spec.id}.preferredZone.w`, spec.preferredZone.w);
    assertPositive(`${spec.id}.preferredZone.h`, spec.preferredZone.h);
  }
  if (spec.allowAccent !== undefined && typeof spec.allowAccent !== "boolean") {
    fail(`文字槽 ${spec.id} 的 allowAccent 必须是布尔值`);
  }
  if (spec.preferAccent !== undefined && typeof spec.preferAccent !== "boolean") {
    fail(`文字槽 ${spec.id} 的 preferAccent 必须是布尔值`);
  }
}

function slotAllowsAccent(spec: TextSlotSpec, options: AssignTextSlotsOptions): boolean {
  return options.allowAccent === true || spec.allowAccent === true || spec.preferAccent === true;
}

function assertFillMap(name: string, fills: Record<string, string> | undefined): void {
  if (fills === undefined) return;
  if (!fills || typeof fills !== "object" || Array.isArray(fills)) fail(`${name} 必须是单元格到色值的映射`);
  for (const [id, color] of Object.entries(fills)) {
    if (!id.trim()) fail(`${name} 的单元格 id 不能为空`);
    pickContrastingInk(color);
  }
}

function resolveAccentColorList(accentColors: AssignTextSlotsOptions["accentColors"]): string[] | undefined {
  if (accentColors === undefined) return undefined;
  if (Array.isArray(accentColors)) {
    accentColors.forEach(color => pickContrastingInk(color ?? ""));
    return accentColors;
  }
  assertFillMap("accentColors", accentColors);
  return undefined;
}

function ownFill(map: Record<string, string> | undefined, id: string): string | undefined {
  if (!map || !Object.hasOwn(map, id)) return undefined;
  const value = map[id];
  return value || undefined;
}

function lookupCellFill(
  cellId: string,
  role: CompositionCellRole,
  options: AssignTextSlotsOptions,
  accentOrder: string[],
): string | undefined {
  const fromCells = ownFill(options.cellFills, cellId);
  if (fromCells) return fromCells;
  const colors = options.accentColors;
  if (colors && !Array.isArray(colors)) {
    const fromAccents = ownFill(colors, cellId);
    if (fromAccents) return fromAccents;
  }
  if (Array.isArray(colors)) {
    const index = accentOrder.indexOf(cellId);
    if (index >= 0 && colors[index]) return colors[index];
  }
  if (role === "accent") return options.accentFill;
  return options.fieldFill;
}

function resolveWorkingFill(
  cell: WorkingCell,
  options: AssignTextSlotsOptions,
  accentOrder: string[],
): string | undefined {
  for (const id of cell.sourceIds) {
    const fill = lookupCellFill(id, cell.role, options, accentOrder);
    if (fill) return fill;
  }
  return lookupCellFill(cell.id, cell.role, options, accentOrder);
}

function workingFrom(cell: CompositionCell): WorkingCell {
  return { ...cell, sourceIds: [cell.id] };
}

function mergeWorking(a: WorkingCell, b: WorkingCell, id: string): WorkingCell {
  const merged = mergeCells(a, b, id);
  return { ...merged, sourceIds: [...a.sourceIds, ...b.sourceIds] };
}

function preferAccentDelta(spec: TextSlotSpec, a: WorkingCell, b: WorkingCell): number {
  if (spec.preferAccent !== true) return 0;
  return Number(isAccentCell(b)) - Number(isAccentCell(a));
}

function pickFittingCell(pool: WorkingCell[], spec: TextSlotSpec, flow: "z" | "column"): WorkingCell | undefined {
  const fitting = pool.filter(cell => cellFitsSpec(cell, spec));
  if (!fitting.length) return undefined;
  fitting.sort((a, b) => {
    const accentDelta = preferAccentDelta(spec, a, b);
    if (accentDelta) return accentDelta;
    const zone = spec.preferredZone;
    if (zone) {
      const overlapDelta = overlapArea(b, zone) - overlapArea(a, zone);
      if (Math.abs(overlapDelta) > 1e-6) return overlapDelta;
    }
    const areaDelta = a.w * a.h - b.w * b.h;
    if (Math.abs(areaDelta) > 1e-6) return areaDelta;
    return flowCompare(flow, a, b);
  });
  return fitting[0];
}

function growCellToFit(seed: WorkingCell, pool: WorkingCell[], spec: TextSlotSpec): WorkingCell | undefined {
  let current = seed;
  const consumed = new Set(seed.sourceIds);
  let guard = 0;
  while (!cellFitsSpec(current, spec) && guard < COMPOSITION_LIMITS.maxCells) {
    guard += 1;
    const neighbors = pool.filter(cell =>
      cell.sourceIds.every(id => !consumed.has(id)) && canMerge(current, cell),
    );
    if (!neighbors.length) return undefined;
    const needW = current.w + 1e-6 < spec.minWidth;
    const needH = current.h + 1e-6 < effectiveMinHeight(spec);
    neighbors.sort((a, b) => {
      const score = (cell: WorkingCell) => {
        let value = 0;
        const horizontal = nearlyEqual(cell.y, current.y) && nearlyEqual(cell.h, current.h);
        const vertical = nearlyEqual(cell.x, current.x) && nearlyEqual(cell.w, current.w);
        if (needW && horizontal) value += 10;
        if (needH && vertical) value += 10;
        if (spec.preferredZone && overlaps(cell, spec.preferredZone)) value += 3;
        return value;
      };
      return score(b) - score(a) || a.y - b.y || a.x - b.x || a.id.localeCompare(b.id);
    });
    const next = neighbors[0]!;
    current = mergeWorking(current, next, `slot-merge-${spec.id}-${guard}`);
    for (const id of next.sourceIds) consumed.add(id);
  }
  return cellFitsSpec(current, spec) ? current : undefined;
}

function assignOneSlot(pool: WorkingCell[], spec: TextSlotSpec, flow: "z" | "column"): WorkingCell {
  const direct = pickFittingCell(pool, spec, flow);
  if (direct) return direct;
  const seeds = [...pool].sort((a, b) => {
    const accentDelta = preferAccentDelta(spec, a, b);
    if (accentDelta) return accentDelta;
    const zone = spec.preferredZone;
    if (zone) {
      const overlapDelta = overlapArea(b, zone) - overlapArea(a, zone);
      if (Math.abs(overlapDelta) > 1e-6) return overlapDelta;
    }
    return flowCompare(flow, a, b);
  });
  const grown: WorkingCell[] = [];
  for (const seed of seeds) {
    const merged = growCellToFit(seed, pool, spec);
    if (merged) grown.push(merged);
  }
  if (!grown.length) {
    fail(`文字槽 ${spec.id} 无法在不缩小字号的前提下放入单元格（需要 ${spec.minWidth}×${effectiveMinHeight(spec)}）`);
  }
  grown.sort((a, b) => {
    const accentDelta = preferAccentDelta(spec, a, b);
    if (accentDelta) return accentDelta;
    const zone = spec.preferredZone;
    if (zone) {
      const overlapDelta = overlapArea(b, zone) - overlapArea(a, zone);
      if (Math.abs(overlapDelta) > 1e-6) return overlapDelta;
    }
    const areaDelta = a.w * a.h - b.w * b.h;
    if (Math.abs(areaDelta) > 1e-6) return areaDelta;
    return flowCompare(flow, a, b);
  });
  return grown[0]!;
}

function assertNoOverlap(rects: Array<CompositionRect & { id: string }>, label: string): void {
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      if (overlapsInterior(rects[i]!, rects[j]!)) fail(`${label}发生重叠：${rects[i]!.id} 与 ${rects[j]!.id}`);
    }
  }
}

/**
 * Assign 1–6 semantic text slots onto a whole-canvas split.
 * Cells merge when a slot cannot fit; text is never shrunk to squeeze into a box.
 * Accent cells stay outside slots unless `allowAccent` or a slot's `preferAccent` opts in.
 */
export function assignTextSlots(
  cells: CompositionCell[],
  specs: TextSlotSpec[],
  options: AssignTextSlotsOptions = {},
): AssignTextSlotsResult {
  if (!Array.isArray(cells) || cells.length < 1) fail("assignTextSlots 需要至少一个单元格");
  if (cells.length > COMPOSITION_LIMITS.maxCells) fail(`单元格数量超过上限 ${COMPOSITION_LIMITS.maxCells}`);
  if (!Array.isArray(specs) || specs.length < 1 || specs.length > COMPOSITION_LIMITS.maxTextSlots) {
    fail(`文字槽数量必须在 1 到 ${COMPOSITION_LIMITS.maxTextSlots} 之间`);
  }
  const flow = options.flow ?? "z";
  if (flow !== "z" && flow !== "column") fail("flow 只接受 z 或 column");
  const bpm = resolveMotionBpm(options.bpm);
  const beatStep = options.beatStep ?? 1;
  if (!Number.isFinite(beatStep) || beatStep <= 0 || beatStep > 8) fail("beatStep 必须在 0 到 8 之间");
  const accentBudget = options.accentBudget ?? DEFAULT_ACCENT_BUDGET;
  if (!Number.isInteger(accentBudget) || accentBudget < 0) fail("accentBudget 必须是非负整数");
  if (accentBudget > COMPOSITION_LIMITS.maxCells) fail(`强调色块数量超过上限 ${COMPOSITION_LIMITS.maxCells}`);
  if (options.allowAccent !== undefined && typeof options.allowAccent !== "boolean") {
    fail("allowAccent 必须是布尔值");
  }
  assertFillMap("cellFills", options.cellFills);
  resolveAccentColorList(options.accentColors);
  if (options.accentFill !== undefined) pickContrastingInk(options.accentFill);
  if (options.fieldFill !== undefined) pickContrastingInk(options.fieldFill);

  const seen = new Set<string>();
  specs.forEach((spec, index) => {
    assertSlotSpec(spec, index);
    if (seen.has(spec.id)) fail(`文字槽 id 重复：${spec.id}`);
    seen.add(spec.id);
  });

  let pool = cells.map(workingFrom);
  for (const cell of pool) {
    assertFinite(`${cell.id}.x`, cell.x);
    assertFinite(`${cell.id}.y`, cell.y);
    assertPositive(`${cell.id}.w`, cell.w);
    assertPositive(`${cell.id}.h`, cell.h);
  }
  const accentOrder = pool.filter(isAccentCell).map(cell => cell.id);

  const ranked = specs
    .map((spec, index) => ({ spec, index, priority: spec.priority ?? DEFAULT_ROLE_PRIORITY[spec.role] }))
    .sort((a, b) => b.priority - a.priority || a.index - b.index);

  const placed: Array<{ spec: TextSlotSpec; cell: WorkingCell }> = [];
  for (const item of ranked) {
    const eligible = slotAllowsAccent(item.spec, options)
      ? pool
      : pool.filter(cell => !isAccentCell(cell));
    if (!eligible.length) {
      fail(`文字槽 ${item.spec.id} 无法在不缩小字号的前提下放入单元格（需要 ${item.spec.minWidth}×${effectiveMinHeight(item.spec)}）`);
    }
    const chosen = assignOneSlot(eligible, item.spec, flow);
    const consumed = new Set(chosen.sourceIds);
    pool = pool.filter(cell => cell.sourceIds.every(id => !consumed.has(id)));
    placed.push({ spec: item.spec, cell: chosen });
  }

  const ordered = [...placed].sort((a, b) => flowCompare(flow, a.cell, b.cell));
  for (let index = 1; index < ordered.length; index += 1) {
    if (!isReadingBefore(flow, ordered[index - 1]!.cell, ordered[index]!.cell)
      && !nearlyEqual(ordered[index - 1]!.cell.x, ordered[index]!.cell.x)
      && !nearlyEqual(ordered[index - 1]!.cell.y, ordered[index]!.cell.y)) {
      fail("文字槽阅读顺序未能保持单调");
    }
    if (!isReadingBefore(flow, ordered[index - 1]!.cell, ordered[index]!.cell)
      && flowCompare(flow, ordered[index - 1]!.cell, ordered[index]!.cell) > 0) {
      fail("文字槽阅读顺序未能保持单调");
    }
  }

  const sharedAxis = resolveSharedAxis(ordered.map(item => item.cell));
  const slots: AssignedTextSlot[] = ordered.map((item, index) => {
    const order = index + 1;
    const revealBeat = round((order - 1) * beatStep);
    const onAccent = isAccentCell(item.cell);
    const fill = onAccent ? resolveWorkingFill(item.cell, options, accentOrder) : undefined;
    return {
      id: item.spec.id,
      role: item.spec.role,
      order,
      cellIds: item.cell.sourceIds,
      minFontPx: item.spec.minFontPx ?? HARD_TEXT_FLOOR_PX,
      sharedAxis,
      revealBeat,
      revealSec: round(beatToSeconds(revealBeat, bpm)),
      x: item.cell.x,
      y: item.cell.y,
      w: item.cell.w,
      h: item.cell.h,
      onAccent,
      ...(onAccent && fill ? { ink: pickContrastingInk(fill) } : {}),
    };
  });

  for (let index = 1; index < slots.length; index += 1) {
    if (slots[index]!.order !== slots[index - 1]!.order + 1) fail("文字槽 order 必须从 1 连续递增");
    if (slots[index]!.revealBeat + 1e-9 < slots[index - 1]!.revealBeat) fail("文字槽揭示拍点必须随阅读顺序递增");
    if (!isReadingBefore(flow, slots[index - 1]!, slots[index]!)
      && flowCompare(flow, slots[index - 1]!, slots[index]!) > 0) {
      fail("文字槽阅读顺序未能保持单调");
    }
  }
  assertNoOverlap(slots, "文字槽");

  const remaining = [...pool].sort((a, b) => b.w * b.h - a.w * a.h || flowCompare(flow, a, b));
  const reservedAccentIds = new Set(remaining.filter(isAccentCell).map(cell => cell.id));
  const accentCandidates = remaining.filter(cell => !reservedAccentIds.has(cell.id));
  const hostedAccentSlots = slots.filter(slot => slot.onAccent).length;
  const extraAccentBudget = Math.max(0, accentBudget - reservedAccentIds.size - hostedAccentSlots);
  const accentIds = new Set([
    ...reservedAccentIds,
    ...accentCandidates.slice(0, Math.min(extraAccentBudget, accentCandidates.length)).map(cell => cell.id),
  ]);
  const leftover: CompositionCell[] = remaining.map(cell => {
    const accent = accentIds.has(cell.id);
    return {
      id: cell.id,
      x: cell.x,
      y: cell.y,
      w: cell.w,
      h: cell.h,
      role: accent ? "accent" as const : "field" as const,
      contrast: accent ? "high" as const : "low" as const,
      depth: cell.depth,
      clipPath: cell.clipPath ?? clipMeta(`clip-${cell.id}`, cell),
    };
  });
  const slotCells: CompositionCell[] = slots.map(slot => ({
    id: `slot-${slot.id}`,
    x: slot.x,
    y: slot.y,
    w: slot.w,
    h: slot.h,
    role: slot.onAccent ? "accent" : "text-safe",
    contrast: slot.onAccent ? "high" : "low",
    depth: 0,
    clipPath: clipMeta(`clip-slot-${slot.id}`, slot),
  }));
  for (const accent of leftover.filter(cell => cell.role === "accent")) {
    for (const slot of slots) {
      if (slot.onAccent) continue;
      if (overlapsInterior(accent, slot)) fail(`强调色块 ${accent.id} 侵入文字槽 ${slot.id}`);
    }
  }
  assertNoOverlap([...slotCells, ...leftover], "构成单元格");
  const resultCells = [...slotCells, ...leftover].sort((a, b) => flowCompare("z", a, b));
  if (resultCells.length > COMPOSITION_LIMITS.maxCells) fail(`单元格数量超过上限 ${COMPOSITION_LIMITS.maxCells}`);
  assertNodeBudget(resultCells.length + slots.length);
  return {
    flow,
    bpm,
    beatStep,
    slots,
    cells: resultCells,
    sharedAxis,
    accentCount: resultCells.filter(cell => cell.role === "accent").length,
  };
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
 * Diagonal wave stagger. BPM comes from shared/beat-grid.ts so composition
 * timing shares the same 40–240 source of truth as the rest of the repo.
 */
export function gridStagger(row: number, col: number, bpm = DEFAULT_MOTION_BPM, stepBeats = 0.25): number {
  if (!Number.isInteger(row) || row < 0) fail("row 必须是非负整数");
  if (!Number.isInteger(col) || col < 0) fail("col 必须是非负整数");
  const resolved = resolveMotionBpm(bpm);
  if (!Number.isFinite(stepBeats) || stepBeats <= 0 || stepBeats > 8) fail("stepBeats 必须在 0 到 8 之间");
  return round((row + col) * stepBeats * beatDurationSec(resolved));
}

function lookupPaintFill(cell: CompositionCell, input: CompositionSvgInput): string | undefined {
  const direct = ownFill(input.cellFills, cell.id);
  if (direct) return direct;
  const slot = input.textSlots?.find(item => `slot-${item.id}` === cell.id);
  if (!slot) return undefined;
  for (const id of slot.cellIds ?? []) {
    const fill = ownFill(input.cellFills, id);
    if (fill) return fill;
  }
  return undefined;
}

function resolveSlotInk(slot: AssignedTextSlot, input: CompositionSvgInput): ContrastingInk | undefined {
  if (slot.ink === "#000000" || slot.ink === "#ffffff") return slot.ink;
  if (slot.onAccent !== true && slot.ink === undefined) return undefined;
  const fills = input.fills ?? {};
  for (const id of slot.cellIds ?? []) {
    const fill = input.cellFills?.[id];
    if (isHexColor(fill)) return pickContrastingInk(fill);
  }
  const host = input.cells?.find(cell =>
    nearlyEqual(cell.x, slot.x)
    && nearlyEqual(cell.y, slot.y)
    && nearlyEqual(cell.w, slot.w)
    && nearlyEqual(cell.h, slot.h),
  );
  const hostFill = host ? lookupPaintFill(host, input) ?? fills[host.role] : fills.accent;
  if (isHexColor(hostFill)) return pickContrastingInk(hostFill);
  if (isHexColor(fills.accent)) return pickContrastingInk(fills.accent);
  return undefined;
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
      defs.push(`<clipPath id="${escapeXml(clip.id)}"><rect x="${clip.x}" y="${clip.y}" width="${clip.w}" height="${clip.h}"/></clipPath>`);
      const painted = lookupPaintFill(cell, input);
      const fill = painted ?? fills[cell.role] ?? (cell.role === "text-safe" ? "none" : "currentColor");
      const opacity = painted
        ? "1"
        : cell.role === "text-safe" ? "0" : cell.contrast === "high" ? "0.88" : "0.18";
      body.push(`<rect data-role="${cell.role}" data-kind="${cell.contrast}" x="${cell.x}" y="${cell.y}" width="${cell.w}" height="${cell.h}" fill="${escapeXml(fill)}" fill-opacity="${opacity}" clip-path="url(#${escapeXml(clip.id)})"/>`);
      nodes += 3;
    }
  }

  if (input.tiles?.length) {
    for (const tile of input.tiles) {
      for (const arc of tile.arcs) {
        body.push(`<path data-role="tile" d="${arcPath(arc)}" fill="none" stroke="${escapeXml(fills.tile ?? "currentColor")}" stroke-width="2"/>`);
        nodes += 1;
      }
    }
  }

  if (input.polar?.length) {
    defs.push(`<circle id="polar-dot" cx="0" cy="0" r="6"/>`);
    nodes += 1;
    for (const item of input.polar) {
      body.push(`<use href="#polar-dot" transform="${escapeXml(item.transform)}" fill="${escapeXml(fills.polar ?? "currentColor")}"/>`);
      nodes += 1;
    }
  }

  if (input.textSlots?.length) {
    if (input.textSlots.length > COMPOSITION_LIMITS.maxTextSlots) {
      fail(`文字槽数量超过上限 ${COMPOSITION_LIMITS.maxTextSlots}`);
    }
    for (const slot of input.textSlots) {
      const fallback = fills["text-slot"] ?? fills["text-safe"] ?? "currentColor";
      const ink = resolveSlotInk(slot, input);
      const stroke = ink ?? fallback;
      body.push(`<rect data-role="text-slot" data-kind="${escapeXml(slot.role)}" data-order="${slot.order}" x="${slot.x}" y="${slot.y}" width="${slot.w}" height="${slot.h}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="2"/>`);
      const fontSize = Math.max(HARD_TEXT_FLOOR_PX, slot.minFontPx);
      const labelY = round(slot.y + Math.min(slot.h - 4, fontSize + 4));
      body.push(`<text data-role="text-slot-label" data-kind="${escapeXml(slot.role)}" x="${round(slot.x + 8)}" y="${labelY}" fill="${escapeXml(stroke)}" font-size="${fontSize}" font-family="sans-serif">${escapeXml(slot.id)}</text>`);
      nodes += 2;
    }
  }

  assertNodeBudget(nodes);
  const defsBlock = defs.length ? `<defs>${defs.join("")}</defs>` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${defsBlock}${body.join("")}</svg>`;
  return sanitizeSvg(svg);
}
