import {
  COLOR_ROLES,
  HARD_TEXT_FLOOR_PX,
  SECONDARY_TEXT_FLOOR_PX,
  canvasScale,
  colorTokensSchema,
  designTokensSchema,
  readabilityFloors,
  type CanvasPreset,
  type ColorRole,
  type DesignTokens,
  type Diagnostic,
  type TokenPresetId,
  type TypeRole,
  TOKEN_PRESET_IDS,
} from "./contract.ts";

const FONT_STACK = "system-ui, \"Noto Sans SC\", \"Source Han Sans SC\", \"PingFang SC\", sans-serif";

function scaleType(canvas: CanvasPreset | undefined, base: Record<TypeRole, number>): Record<TypeRole, number> {
  const scale = canvas ? canvasScale(canvas) : 1;
  const floors = canvas ? readabilityFloors(canvas) : { secondary: SECONDARY_TEXT_FLOOR_PX, hard: HARD_TEXT_FLOOR_PX };
  const next = { ...base };
  for (const role of Object.keys(next) as TypeRole[]) {
    next[role] = Math.round(base[role] * scale * 10) / 10;
  }
  next.secondary = Math.max(next.secondary, floors.secondary);
  next.caption = Math.max(next.caption, floors.hard);
  next.body = Math.max(next.body, floors.secondary);
  return next;
}

const BASE_TYPE: Record<TypeRole, number> = {
  display: 52,
  headline: 40,
  title: 26,
  body: 22,
  secondary: 18,
  caption: 14,
};

function preset(
  id: TokenPresetId,
  label: string,
  colors: DesignTokens["colors"],
): DesignTokens {
  return {
    id,
    label,
    preset: true,
    colors,
    type: { ...BASE_TYPE },
    fontFamily: FONT_STACK,
  };
}

/** Swappable example token sets. These are presets, not locked themes or skins. */
export const TOKEN_PRESETS: Record<TokenPresetId, DesignTokens> = {
  "editorial-paper": preset("editorial-paper", "Editorial paper (swappable preset)", {
    surface: "#F7F1E6",
    surfaceMuted: "#E8DCC8",
    ink: "#1C1916",
    inkMuted: "#4A433C",
    accent: "#9B2C2C",
    accentInk: "#FFF8F0",
    border: "#C4B5A0",
    signal: "#8A4B08",
  }),
  "tech-slate": preset("tech-slate", "Tech slate (swappable preset)", {
    surface: "#121820",
    surfaceMuted: "#1C2530",
    ink: "#E8EEF4",
    inkMuted: "#A8B4C0",
    accent: "#3DDCFF",
    accentInk: "#06202A",
    border: "#2E3A48",
    signal: "#F5C542",
  }),
  "breaking-contrast": preset("breaking-contrast", "Breaking contrast (swappable preset)", {
    surface: "#0A0A0A",
    surfaceMuted: "#1A1A1A",
    ink: "#FFFFFF",
    inkMuted: "#D0D0D0",
    accent: "#E10600",
    accentInk: "#FFFFFF",
    border: "#F2F2F2",
    signal: "#FFD400",
  }),
};

export const tokenPresetIds = TOKEN_PRESET_IDS;

export function resolveTokens(input: TokenPresetId | DesignTokens | string | undefined, canvas?: CanvasPreset): DesignTokens {
  if (input === undefined || typeof input === "string") {
    const presetId = input ?? "editorial-paper";
    if (!Object.hasOwn(TOKEN_PRESETS, presetId)) throw new Error("未知的语义色板预设");
    const raw = TOKEN_PRESETS[presetId as TokenPresetId];
    const colors = colorTokensSchema.parse(raw.colors);
    return {
      ...raw,
      preset: true,
      colors,
      type: scaleType(canvas, raw.type),
      fontFamily: raw.fontFamily || FONT_STACK,
    };
  }
  const raw = designTokensSchema.parse(input);
  const colors = colorTokensSchema.parse(raw.colors);
  return {
    ...raw,
    preset: true,
    colors,
    type: { ...raw.type },
    fontFamily: raw.fontFamily || FONT_STACK,
  };
}

function channel(hex: string, start: number): number {
  return Number.parseInt(hex.slice(start, start + 2), 16);
}

function linearize(value: number): number {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const color = hexColor(hex);
  const r = linearize(channel(color, 1));
  const g = linearize(channel(color, 3));
  const b = linearize(channel(color, 5));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

function hexColor(value: string): string {
  const parsed = colorTokensSchema.shape.surface.safeParse(value);
  if (!parsed.success) throw new Error("色值须为 #RRGGBB");
  return parsed.data;
}

export const WCAG_PAIRS: { fg: ColorRole; bg: ColorRole; min: number; label: string }[] = [
  { fg: "ink", bg: "surface", min: 4.5, label: "ink/surface" },
  { fg: "inkMuted", bg: "surface", min: 4.5, label: "inkMuted/surface" },
  { fg: "ink", bg: "surfaceMuted", min: 4.5, label: "ink/surfaceMuted" },
  { fg: "accentInk", bg: "accent", min: 4.5, label: "accentInk/accent" },
];

export function validateContrast(tokens: DesignTokens): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const pair of WCAG_PAIRS) {
    const ratio = contrastRatio(tokens.colors[pair.fg], tokens.colors[pair.bg]);
    const pass = ratio + 1e-9 >= pair.min;
    diagnostics.push({
      code: pass ? "contrast-pass" : "contrast-fail",
      severity: pass ? "info" : "error",
      message: pass
        ? `${pair.label} 对比度 ${ratio.toFixed(2)}:1，达到 WCAG 2.1 AA`
        : `${pair.label} 对比度 ${ratio.toFixed(2)}:1，低于 WCAG 2.1 AA ${pair.min}:1`,
      path: `tokens.colors.${pair.fg}`,
      evidence: { ratio: Number(ratio.toFixed(3)), min: pair.min, pass },
    });
  }
  return diagnostics;
}

export function validateTypography(tokens: DesignTokens, canvas: CanvasPreset): Diagnostic[] {
  const floors = readabilityFloors(canvas);
  const diagnostics: Diagnostic[] = [];
  for (const role of Object.keys(tokens.type) as TypeRole[]) {
    const size = tokens.type[role];
    if (size + 1e-9 < floors.hard) {
      diagnostics.push({
        code: "type-hard-floor",
        severity: "error",
        message: `${role} 字号 ${size}px 低于 ${floors.hard}px 硬下限`,
        path: `tokens.type.${role}`,
        evidence: { size, floor: floors.hard },
      });
    }
  }
  if (tokens.type.secondary + 1e-9 < floors.secondary) {
    diagnostics.push({
      code: "type-secondary-floor",
      severity: "error",
      message: `次要文字 ${tokens.type.secondary}px 低于 720p 可读下限 ${floors.secondary}px`,
      path: "tokens.type.secondary",
      evidence: { size: tokens.type.secondary, floor: floors.secondary },
    });
  }
  return diagnostics;
}

export function assertColorRoles(tokens: DesignTokens): void {
  for (const role of COLOR_ROLES) {
    if (!Object.hasOwn(tokens.colors, role)) throw new Error(`缺少语义色角色 ${role}`);
  }
}
