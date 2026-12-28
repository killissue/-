import { z } from "zod";

/** Timeline-agnostic vector design unit contract. Distinct from director-unit/v1 catalog manifests. */
export const DESIGN_UNIT_SCHEMA = "design-unit@1" as const;

export const ASPECT_IDS = ["16:9", "3:4", "9:16", "1:1"] as const;
export type AspectId = (typeof ASPECT_IDS)[number];
export const aspectIdSchema = z.enum(ASPECT_IDS);

export const LAYOUT_ROLES = [
  "masthead",
  "headline",
  "summary",
  "visual-slot",
  "points",
  "lower-third",
  "source",
] as const;
export type LayoutRole = (typeof LAYOUT_ROLES)[number];

export const COLOR_ROLES = [
  "surface",
  "surfaceMuted",
  "ink",
  "inkMuted",
  "accent",
  "accentInk",
  "border",
  "signal",
] as const;
export type ColorRole = (typeof COLOR_ROLES)[number];

export const TYPE_ROLES = ["display", "headline", "title", "body", "secondary", "caption"] as const;
export type TypeRole = (typeof TYPE_ROLES)[number];

export const TOKEN_PRESET_IDS = ["editorial-paper", "tech-slate", "breaking-contrast"] as const;
export type TokenPresetId = (typeof TOKEN_PRESET_IDS)[number];

export const NEWS_MOTIFS = ["bars", "orbit", "grid", "pulse", "split"] as const;
export type NewsMotif = (typeof NEWS_MOTIFS)[number];

export const hexColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "色值须为 #RRGGBB");

export type CanvasPreset = {
  id: AspectId;
  width: number;
  height: number;
  /** Safe-area inset in px. Always >= 48 on the 720p / 1280px reference canvases. */
  margin: number;
  label: string;
};

export const CANVAS_PRESETS: Record<AspectId, CanvasPreset> = {
  "16:9": { id: "16:9", width: 1280, height: 720, margin: 48, label: "video / cover" },
  "3:4": { id: "3:4", width: 900, height: 1200, margin: 54, label: "briefing card" },
  "9:16": { id: "9:16", width: 720, height: 1280, margin: 48, label: "vertical card" },
  "1:1": { id: "1:1", width: 1080, height: 1080, margin: 54, label: "social square" },
};

export const REFERENCE_SHORT_SIDE = 720;
export const SECONDARY_TEXT_FLOOR_PX = 18;
export const HARD_TEXT_FLOOR_PX = 12;

export type Rect = { x: number; y: number; w: number; h: number };

export type DiagnosticSeverity = "error" | "warning" | "info";
export type Diagnostic = {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  path?: string;
  slot?: LayoutRole | string;
  evidence?: Record<string, string | number | boolean>;
};

export type OverflowWarning = {
  slot: LayoutRole | string;
  code: "line-budget" | "char-budget" | "slot-overflow" | "collision";
  message: string;
  used: number;
  budget: number;
  leftover?: string;
};

export type TextLine = { text: string; x: number; y: number };

export type LayoutSlot = {
  role: LayoutRole;
  id: string;
  box: Rect;
  lines: TextLine[];
  fontSize: number;
  typeRole: TypeRole;
  fillRole: ColorRole;
  budget: { maxLines: number; maxChars: number; maxWidth: number };
};

export type VectorPrimitive =
  | { kind: "rect"; x: number; y: number; w: number; h: number; fillRole: ColorRole; strokeRole?: ColorRole; rx?: number }
  | { kind: "circle"; cx: number; cy: number; r: number; fillRole: ColorRole; strokeRole?: ColorRole }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; strokeRole: ColorRole; strokeWidth: number }
  | { kind: "polygon"; points: string; fillRole: ColorRole; strokeRole?: ColorRole };

export type DesignUnit = {
  schema: typeof DESIGN_UNIT_SCHEMA;
  kind: "news-briefing";
  aspect: AspectId;
  canvas: CanvasPreset;
  tokens: DesignTokens;
  slots: LayoutSlot[];
  primitives: { slot: LayoutRole; items: VectorPrimitive[] };
  overflowWarnings: OverflowWarning[];
  content: NewsBriefingContent;
};

export type ColorTokens = Record<ColorRole, string>;
export type TypeScale = Record<TypeRole, number>;

export type DesignTokens = {
  id: string;
  label: string;
  /** Swappable preset marker; never a locked theme. */
  preset: true;
  colors: ColorTokens;
  type: TypeScale;
  fontFamily: string;
};

export type NewsBriefingContent = {
  edition: string;
  category: string;
  headline: string;
  summary: string;
  points: string[];
  visualMotif: NewsMotif;
  lowerThird: string;
  source: string;
  timestamp: string;
};

const boundedText = (max: number) => z.string().trim().min(1).max(max);

export const newsBriefingContentSchema = z.strictObject({
  edition: boundedText(40),
  category: boundedText(24),
  headline: boundedText(120),
  summary: boundedText(280),
  points: z.array(boundedText(80)).min(1).max(6),
  visualMotif: z.enum(NEWS_MOTIFS).default("orbit"),
  lowerThird: boundedText(80),
  source: boundedText(60),
  timestamp: boundedText(40),
});

export const colorTokensSchema = z.strictObject({
  surface: hexColorSchema,
  surfaceMuted: hexColorSchema,
  ink: hexColorSchema,
  inkMuted: hexColorSchema,
  accent: hexColorSchema,
  accentInk: hexColorSchema,
  border: hexColorSchema,
  signal: hexColorSchema,
});

export const typeScaleSchema = z.strictObject({
  display: z.number().positive().max(200),
  headline: z.number().positive().max(200),
  title: z.number().positive().max(200),
  body: z.number().positive().max(200),
  secondary: z.number().positive().max(200),
  caption: z.number().positive().max(200),
});

export const designTokensSchema = z.strictObject({
  id: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(80),
  preset: z.literal(true),
  colors: colorTokensSchema,
  type: typeScaleSchema,
  fontFamily: z.string().trim().min(1).max(160),
});

export const tokenRefSchema = z.union([z.enum(TOKEN_PRESET_IDS), designTokensSchema]);

export const createDesignUnitInputSchema = z.strictObject({
  kind: z.literal("news-briefing").default("news-briefing"),
  aspect: aspectIdSchema.default("16:9"),
  tokens: tokenRefSchema.optional(),
  content: newsBriefingContentSchema,
});

export type CreateDesignUnitInput = z.input<typeof createDesignUnitInputSchema>;

export function canvasScale(canvas: CanvasPreset): number {
  return Math.min(canvas.width, canvas.height) / REFERENCE_SHORT_SIDE;
}

export function readabilityFloors(canvas: CanvasPreset): { secondary: number; hard: number } {
  const scale = canvasScale(canvas);
  return {
    secondary: SECONDARY_TEXT_FLOOR_PX * scale,
    hard: Math.max(HARD_TEXT_FLOOR_PX, HARD_TEXT_FLOOR_PX * scale),
  };
}

export function safeBox(canvas: CanvasPreset): Rect {
  return {
    x: canvas.margin,
    y: canvas.margin,
    w: canvas.width - canvas.margin * 2,
    h: canvas.height - canvas.margin * 2,
  };
}

export function rectsOverlap(a: Rect, b: Rect, gap = 0): boolean {
  return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
}

export function rectInside(inner: Rect, outer: Rect): boolean {
  return inner.x >= outer.x - 0.01
    && inner.y >= outer.y - 0.01
    && inner.x + inner.w <= outer.x + outer.w + 0.01
    && inner.y + inner.h <= outer.y + outer.h + 0.01;
}
