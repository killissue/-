import { z } from "zod";
import { COLOR_ROLES, TOKEN_PRESET_IDS, resolveTokens } from "../vector-design-unit/index.ts";

/** CSS-safe hex only: #RGB or #RRGGBB. Rejects names, functions, and injection payloads. */
export const CSS_SAFE_HEX = /^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;

export const cssSafeHexSchema = z.string().regex(CSS_SAFE_HEX, "色值须为 CSS 安全的 #RGB 或 #RRGGBB");

export type CupAppearanceColors = {
  body?: string;
  handle?: string;
  lid?: string;
  accent?: string;
};

export function isCssSafeHex(value: unknown): value is string {
  return typeof value === "string" && CSS_SAFE_HEX.test(value);
}

export function parseCssSafeHex(value: unknown, label = "色值"): string {
  if (!isCssSafeHex(value)) {
    throw new Error(`${label}须为 CSS 安全的 #RGB 或 #RRGGBB`);
  }
  return normalizeCssSafeHex(value);
}

export function normalizeCssSafeHex(value: string): string {
  const hex = parseCssSafeHexInput(value);
  if (hex.length === 4) {
    return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`.toUpperCase();
  }
  return hex.toUpperCase();
}

function parseCssSafeHexInput(value: string): string {
  if (!CSS_SAFE_HEX.test(value)) {
    throw new Error("色值须为 CSS 安全的 #RGB 或 #RRGGBB");
  }
  return value;
}

export type ResolvedProductColors = {
  surface: string;
  surfaceMuted: string;
  ink: string;
  inkMuted: string;
  accent: string;
  accentInk: string;
  border: string;
  body: string;
  handle: string;
  lid: string;
};

export function resolveProductColors(spec: {
  appearance: {
    token_preset: (typeof TOKEN_PRESET_IDS)[number];
    body_role: (typeof COLOR_ROLES)[number];
    handle_role: (typeof COLOR_ROLES)[number];
    lid_role: (typeof COLOR_ROLES)[number];
    accent_role: (typeof COLOR_ROLES)[number];
    colors?: CupAppearanceColors;
  };
}): ResolvedProductColors {
  const tokens = resolveTokens(spec.appearance.token_preset);
  const overrides = spec.appearance.colors;
  const pick = (override: string | undefined, fallback: string, label: string) =>
    parseCssSafeHex(override ?? fallback, label);
  return {
    surface: parseCssSafeHex(tokens.colors.surface, "surface"),
    surfaceMuted: parseCssSafeHex(tokens.colors.surfaceMuted, "surfaceMuted"),
    ink: parseCssSafeHex(tokens.colors.ink, "ink"),
    inkMuted: parseCssSafeHex(tokens.colors.inkMuted, "inkMuted"),
    accent: pick(overrides?.accent, tokens.colors[spec.appearance.accent_role], "accent"),
    accentInk: parseCssSafeHex(tokens.colors.accentInk, "accentInk"),
    border: parseCssSafeHex(tokens.colors.border, "border"),
    body: pick(overrides?.body, tokens.colors[spec.appearance.body_role], "body"),
    handle: pick(overrides?.handle, tokens.colors[spec.appearance.handle_role], "handle"),
    lid: pick(overrides?.lid, tokens.colors[spec.appearance.lid_role], "lid"),
  };
}
