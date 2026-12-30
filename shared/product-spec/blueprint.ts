import {
  HARD_TEXT_FLOOR_PX,
  SECONDARY_TEXT_FLOOR_PX,
  escapeXml,
  sanitizeSvg,
} from "../vector-design-unit/index.ts";
import { resolveProductColors } from "./color.ts";
import type { ProductSpec } from "./contract.ts";
import { assertVerified, formatMm, type VerifyResult } from "./verify.ts";

const CANVAS = { width: 1280, height: 900 };
const FONT = "system-ui, \"Noto Sans SC\", \"Source Han Sans SC\", \"PingFang SC\", sans-serif";
const TITLE_SIZE = 28;
const BODY_SIZE = Math.max(SECONDARY_TEXT_FLOOR_PX, 18);
const CAPTION_SIZE = Math.max(HARD_TEXT_FLOOR_PX, 14);
const EXPLODE_LID_MM = 22;
const EXPLODE_HANDLE_MM = 26;
const LABEL_PAD = 8;

export type Box = { minX: number; minY: number; maxX: number; maxY: number };

export type BlueprintViewKind = "assembled" | "exploded";

type PartGeom = {
  id: string;
  label: string;
  box: Box;
  draw: (map: Mapper) => string[];
};

type Mapper = {
  x: (mm: number) => number;
  y: (mm: number) => number;
  s: (mm: number) => number;
};

function emptyBox(): Box {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

export function unionBoxes(boxes: readonly Box[]): Box {
  const out = emptyBox();
  for (const box of boxes) {
    if (!Number.isFinite(box.minX)) continue;
    out.minX = Math.min(out.minX, box.minX);
    out.minY = Math.min(out.minY, box.minY);
    out.maxX = Math.max(out.maxX, box.maxX);
    out.maxY = Math.max(out.maxY, box.maxY);
  }
  if (!Number.isFinite(out.minX)) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  return out;
}

export function padBox(box: Box, pad: number): Box {
  return { minX: box.minX - pad, minY: box.minY - pad, maxX: box.maxX + pad, maxY: box.maxY + pad };
}

export function boxFromPoints(points: readonly (readonly [number, number])[]): Box {
  return unionBoxes(points.map(([x, y]) => ({ minX: x, minY: y, maxX: x, maxY: y })));
}

function textWidth(content: string, size: number): number {
  return Math.max(size, content.length * size * 0.62);
}

function textBox(x: number, y: number, content: string, size: number, anchor: "start" | "middle" | "end"): Box {
  const w = textWidth(content, size);
  const left = anchor === "middle" ? x - w / 2 : anchor === "end" ? x - w : x;
  return { minX: left, minY: y - size, maxX: left + w, maxY: y + LABEL_PAD };
}

function text(
  x: number,
  y: number,
  content: string,
  fill: string,
  size: number,
  weight = 500,
  anchor: "start" | "middle" | "end" = "start",
): string {
  return `<text x="${round(x)}" y="${round(y)}" fill="${fill}" font-family="${escapeXml(FONT)}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${escapeXml(content)}</text>`;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function calloutAnchor(part: PartGeom): { x: number; y: number; dir: 1 | -1 } {
  if (part.id === "body") return { x: part.box.minX - 10, y: part.box.minY + 18, dir: -1 };
  if (part.id === "lid") return { x: part.box.maxX + 10, y: part.box.maxY + 10, dir: 1 };
  return { x: part.box.maxX + 10, y: (part.box.minY + part.box.maxY) / 2, dir: 1 };
}

function cupParts(spec: ProductSpec, view: BlueprintViewKind): PartGeom[] {
  const lidLift = view === "exploded" && spec.lid ? EXPLODE_LID_MM : 0;
  const handleShift = view === "exploded" && spec.handle ? EXPLODE_HANDLE_MM : 0;
  const topR = spec.top_diameter_mm / 2;
  const botR = spec.bottom_diameter_mm / 2;
  const parts: PartGeom[] = [];

  const bodyBox: Box = {
    minX: -Math.max(topR, botR),
    minY: 0,
    maxX: Math.max(topR, botR),
    maxY: spec.height_mm,
  };
  parts.push({
    id: "body",
    label: "杯身",
    box: bodyBox,
    draw: map => {
      const leftBot = map.x(-botR);
      const rightBot = map.x(botR);
      const leftTop = map.x(-topR);
      const rightTop = map.x(topR);
      const y0 = map.y(0);
      const y1 = map.y(spec.height_mm);
      return [`<polygon data-part="body" points="${round(leftBot)},${round(y0)} ${round(rightBot)},${round(y0)} ${round(rightTop)},${round(y1)} ${round(leftTop)},${round(y1)}" fill="none" stroke-width="2"/>`];
    },
  });

  if (spec.handle) {
    const rx = spec.handle.clearance_width_mm / 2 + spec.handle.thickness_mm / 2;
    const ry = spec.handle.clearance_height_mm / 2 + spec.handle.thickness_mm / 2;
    const cx = (spec.top_diameter_mm + spec.bottom_diameter_mm) / 4 - 1.6 + handleShift;
    const cy = spec.height_mm * 0.5;
    parts.push({
      id: "handle",
      label: "把手",
      box: { minX: cx - rx - spec.handle.thickness_mm / 2, minY: cy - ry - spec.handle.thickness_mm / 2, maxX: cx + rx + spec.handle.thickness_mm / 2, maxY: cy + ry + spec.handle.thickness_mm / 2 },
      draw: map => {
        const sw = Math.max(4, map.s(spec.handle!.thickness_mm) * 0.55);
        return [`<ellipse data-part="handle" cx="${round(map.x(cx))}" cy="${round(map.y(cy))}" rx="${round(map.s(rx))}" ry="${round(map.s(ry))}" fill="none" stroke-width="${round(sw)}"/>`];
      },
    });
  }

  if (spec.lid) {
    const lidR = spec.top_diameter_mm / 2 + spec.lid.fit_clearance_mm;
    const y0 = spec.height_mm + 0.4 + lidLift;
    const y1 = y0 + spec.lid.height_mm;
    parts.push({
      id: "lid",
      label: "杯盖",
      box: { minX: -lidR, minY: y0, maxX: lidR, maxY: y1 },
      draw: map => [
        `<rect data-part="lid" x="${round(map.x(-lidR))}" y="${round(map.y(y1))}" width="${round(map.s(lidR * 2))}" height="${round(map.s(spec.lid!.height_mm))}" fill="none" stroke-width="2" rx="3"/>`,
      ],
    });
  }

  return parts;
}

type Annotation = { box: Box; svg: string[] };

function annotateView(
  spec: ProductSpec,
  verification: VerifyResult,
  view: BlueprintViewKind,
  parts: PartGeom[],
): { parts: PartGeom[]; annotations: Annotation[]; content: Box } {
  const geo = verification.annotations.geometric;
  const content = padBox(unionBoxes(parts.map(part => part.box)), 6);
  const annotations: Annotation[] = [];
  const heightLabel = `${formatMm(geo.height_mm)} mm`;
  const topLabel = `口径 ${formatMm(geo.top_diameter_mm)} mm`;
  const botLabel = `底径 ${formatMm(geo.bottom_diameter_mm)} mm`;
  const dimX = content.minX - 14;
  const topY = content.maxY + 12;
  const botY = content.minY - 12;

  annotations.push({
    box: unionBoxes([
      { minX: dimX, minY: 0, maxX: content.minX, maxY: spec.height_mm },
      textBox(dimX - 4, spec.height_mm / 2, heightLabel, CAPTION_SIZE, "end"),
    ]),
    svg: [],
  });
  annotations.push({
    box: unionBoxes([
      { minX: -spec.top_diameter_mm / 2, minY: topY, maxX: spec.top_diameter_mm / 2, maxY: topY },
      textBox(0, topY + 16, topLabel, CAPTION_SIZE, "middle"),
    ]),
    svg: [],
  });
  annotations.push({
    box: unionBoxes([
      { minX: -spec.bottom_diameter_mm / 2, minY: botY, maxX: spec.bottom_diameter_mm / 2, maxY: botY },
      textBox(0, botY - 8, botLabel, CAPTION_SIZE, "middle"),
    ]),
    svg: [],
  });

  parts.forEach((part, index) => {
    const place = calloutAnchor(part);
    annotations.push({
      box: unionBoxes([
        { minX: place.x - 8, minY: place.y - 8, maxX: place.x + 8, maxY: place.y + 8 },
        textBox(place.x + place.dir * 12, place.y + 4, part.label, CAPTION_SIZE, place.dir < 0 ? "end" : "start"),
      ]),
      svg: [],
    });
    void index;
  });

  if (view === "exploded" && spec.handle) {
    annotations.push({
      box: textBox(content.maxX, content.minY - 22, "爆炸间距示意", CAPTION_SIZE, "end"),
      svg: [],
    });
  }

  const framed = padBox(unionBoxes([content, ...annotations.map(item => item.box)]), 10);
  return { parts, annotations, content: framed };
}

function fitMapper(box: Box, field: { x: number; y: number; w: number; h: number }): Mapper {
  const spanX = Math.max(1e-6, box.maxX - box.minX);
  const spanY = Math.max(1e-6, box.maxY - box.minY);
  const scale = Math.min(field.w / spanX, field.h / spanY);
  const ox = field.x + (field.w - spanX * scale) / 2;
  const oy = field.y + (field.h - spanY * scale) / 2;
  return {
    s: mm => mm * scale,
    x: mm => ox + (mm - box.minX) * scale,
    y: mm => oy + (box.maxY - mm) * scale,
  };
}

function drawView(
  spec: ProductSpec,
  verification: VerifyResult,
  view: BlueprintViewKind,
  field: { x: number; y: number; w: number; h: number },
  colors: ReturnType<typeof resolveProductColors>,
): { svg: string[]; frame: Box; mapped: Box } {
  const rawParts = cupParts(spec, view);
  const planned = annotateView(spec, verification, view, rawParts);
  const map = fitMapper(planned.content, field);
  const geo = verification.annotations.geometric;
  const svg: string[] = [];
  svg.push(`<g data-view="${view}" fill="none" stroke="${colors.ink}">`);
  svg.push(text(field.x + field.w / 2, field.y - 10, view === "exploded" ? "爆炸图 / mm" : "装配图 / mm", colors.ink, BODY_SIZE, 700, "middle"));

  for (const part of planned.parts) {
    const stroke = part.id === "handle" ? colors.handle : part.id === "lid" ? colors.lid : colors.body;
    svg.push(`<g stroke="${stroke}">`);
    svg.push(...part.draw(map));
    svg.push(`</g>`);
  }

  const content = padBox(unionBoxes(planned.parts.map(part => part.box)), 6);
  const dimX = map.x(content.minX - 14);
  svg.push(`<line x1="${round(dimX)}" y1="${round(map.y(0))}" x2="${round(dimX)}" y2="${round(map.y(spec.height_mm))}" stroke="${colors.accent}" stroke-width="1.5"/>`);
  svg.push(text(dimX - 4, (map.y(0) + map.y(spec.height_mm)) / 2, `${formatMm(geo.height_mm)} mm`, colors.ink, CAPTION_SIZE, 600, "end"));
  svg.push(`<line x1="${round(map.x(-spec.top_diameter_mm / 2))}" y1="${round(map.y(content.maxY + 12))}" x2="${round(map.x(spec.top_diameter_mm / 2))}" y2="${round(map.y(content.maxY + 12))}" stroke="${colors.accent}" stroke-width="1.5"/>`);
  svg.push(text(map.x(0), map.y(content.maxY + 12) - 8, `口径 ${formatMm(geo.top_diameter_mm)} mm`, colors.ink, CAPTION_SIZE, 600, "middle"));
  svg.push(`<line x1="${round(map.x(-spec.bottom_diameter_mm / 2))}" y1="${round(map.y(content.minY - 12))}" x2="${round(map.x(spec.bottom_diameter_mm / 2))}" y2="${round(map.y(content.minY - 12))}" stroke="${colors.accent}" stroke-width="1.5"/>`);
  svg.push(text(map.x(0), map.y(content.minY - 12) + 16, `底径 ${formatMm(geo.bottom_diameter_mm)} mm`, colors.ink, CAPTION_SIZE, 600, "middle"));

  planned.parts.forEach((part, index) => {
    const place = calloutAnchor(part);
    const markerX = map.x(place.x);
    const markerY = map.y(place.y);
    svg.push(`<circle cx="${round(markerX)}" cy="${round(markerY)}" r="8" fill="${colors.surface}" stroke="${colors.ink}" stroke-width="1.4"/>`);
    svg.push(text(markerX, markerY + 4, String(index + 1), colors.ink, CAPTION_SIZE, 700, "middle"));
    svg.push(text(markerX + place.dir * 12, markerY + 4, part.label, colors.ink, CAPTION_SIZE, 600, place.dir < 0 ? "end" : "start"));
  });

  svg.push(`</g>`);

  const mappedPoints: Box[] = [];
  for (const part of planned.parts) {
    mappedPoints.push({
      minX: map.x(part.box.minX),
      minY: map.y(part.box.maxY),
      maxX: map.x(part.box.maxX),
      maxY: map.y(part.box.minY),
    });
  }
  mappedPoints.push({
    minX: dimX - textWidth(`${formatMm(geo.height_mm)} mm`, CAPTION_SIZE) - 4,
    minY: map.y(spec.height_mm),
    maxX: dimX,
    maxY: map.y(0),
  });
  planned.parts.forEach(part => {
    const place = calloutAnchor(part);
    const markerX = map.x(place.x);
    const markerY = map.y(place.y);
    const labelW = textWidth(part.label, CAPTION_SIZE);
    mappedPoints.push({
      minX: place.dir < 0 ? markerX - 12 - labelW : markerX - 8,
      minY: markerY - 8,
      maxX: place.dir < 0 ? markerX + 8 : markerX + 12 + labelW,
      maxY: markerY + 8,
    });
  });

  return { svg, frame: planned.content, mapped: unionBoxes(mappedPoints) };
}

export function measureBlueprintFrame(spec: ProductSpec, verification: VerifyResult, view: BlueprintViewKind): Box {
  assertVerified(verification);
  return annotateView(spec, verification, view, cupParts(spec, view)).content;
}

export function renderBlueprintSvg(spec: ProductSpec, verification: VerifyResult): string {
  assertVerified(verification);
  const colors = resolveProductColors(spec);
  const assembledField = { x: 56, y: 168, w: 540, h: 620 };
  const explodedField = { x: 684, y: 168, w: 540, h: 620 };
  const assembled = drawView(spec, verification, "assembled", assembledField, colors);
  const exploded = drawView(spec, verification, "exploded", explodedField, colors);

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS.width}" height="${CANVAS.height}" viewBox="0 0 ${CANVAS.width} ${CANVAS.height}" role="img" aria-label="${escapeXml(spec.name)} 工程蓝图" data-unit="product-spec@1" data-kind="cup-blueprint">`,
    `<rect x="0" y="0" width="${CANVAS.width}" height="${CANVAS.height}" fill="${colors.surface}"/>`,
    `<rect x="24" y="24" width="1232" height="852" fill="${colors.surfaceMuted}" stroke="${colors.border}" stroke-width="2" rx="18"/>`,
    `<rect x="40" y="40" width="1200" height="72" fill="${colors.accent}" rx="12"/>`,
    text(64, 84, spec.name, colors.accentInk, TITLE_SIZE, 700),
    text(1216, 72, "product-spec@1", colors.accentInk, CAPTION_SIZE, 600, "end"),
    text(1216, 94, "装配 / 爆炸工程蓝图", colors.accentInk, CAPTION_SIZE, 500, "end"),
    text(64, 140, "几何实算尺寸用于标注；爆炸间距为示意，不替代实测。", colors.inkMuted, CAPTION_SIZE, 500),
    ...assembled.svg,
    ...exploded.svg,
    text(64, 860, "FIG. 01 装配", colors.ink, CAPTION_SIZE, 600),
    text(684, 860, "FIG. 02 爆炸", colors.ink, CAPTION_SIZE, 600),
    text(1216, 860, "ILLUSTRATIVE / NOT FOR MANUFACTURE", colors.inkMuted, CAPTION_SIZE, 500, "end"),
    `</svg>`,
  ];
  return sanitizeSvg(parts.join(""));
}

export function blueprintMappedBoxes(spec: ProductSpec, verification: VerifyResult): { assembled: Box; exploded: Box } {
  const colors = resolveProductColors(spec);
  return {
    assembled: drawView(spec, verification, "assembled", { x: 56, y: 168, w: 540, h: 620 }, colors).mapped,
    exploded: drawView(spec, verification, "exploded", { x: 684, y: 168, w: 540, h: 620 }, colors).mapped,
  };
}
