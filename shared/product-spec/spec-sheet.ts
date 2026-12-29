import {
  HARD_TEXT_FLOOR_PX,
  SECONDARY_TEXT_FLOOR_PX,
  escapeXml,
  resolveTokens,
  sanitizeSvg,
  validateContrast,
  wrapText,
} from "../vector-design-unit/index.ts";
import type { ProductSpec } from "./contract.ts";
import { assertVerified, formatMl, formatMm, type VerifyResult } from "./verify.ts";

const CANVAS = { width: 1280, height: 900 };
const FONT = "system-ui, \"Noto Sans SC\", \"Source Han Sans SC\", \"PingFang SC\", sans-serif";
const TITLE_SIZE = 32;
const BODY_SIZE = Math.max(SECONDARY_TEXT_FLOOR_PX, 20);
const CAPTION_SIZE = Math.max(HARD_TEXT_FLOOR_PX, 16);

function text(
  x: number,
  y: number,
  content: string,
  fill: string,
  size: number,
  weight = 500,
  anchor: "start" | "middle" | "end" = "start",
): string {
  return `<text x="${x}" y="${y}" fill="${fill}" font-family="${escapeXml(FONT)}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${escapeXml(content)}</text>`;
}

function dimLine(x1: number, y1: number, x2: number, y2: number, stroke: string): string {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="1.5"/>`;
}

export function renderSpecSheetSvg(spec: ProductSpec, verification: VerifyResult): string {
  assertVerified(verification);
  const tokens = resolveTokens(spec.appearance.token_preset);
  const contrast = validateContrast(tokens).filter(item => item.severity === "error");
  if (contrast.length) throw new Error(contrast.map(item => item.message).join("；"));

  const geo = verification.annotations.geometric;
  const ink = tokens.colors.ink;
  const muted = tokens.colors.inkMuted;
  const surface = tokens.colors.surface;
  const mutedSurface = tokens.colors.surfaceMuted;
  const accent = tokens.colors.accent;
  const accentInk = tokens.colors.accentInk;
  const border = tokens.colors.border;
  const body = tokens.colors[spec.appearance.body_role];
  const handleColor = tokens.colors[spec.appearance.handle_role];
  const lidColor = tokens.colors[spec.appearance.lid_role];

  const handleOut = spec.handle ? spec.handle.clearance_width_mm + spec.handle.thickness_mm : 0;
  const lidH = spec.lid ? spec.lid.height_mm + 6 : 0;
  const drawW = Math.max(spec.top_diameter_mm, spec.bottom_diameter_mm) + handleOut + 18;
  const drawH = spec.height_mm + lidH + 28;
  const scale = Math.min(250 / drawW, 420 / drawH);
  const frontOx = 176;
  const frontOy = 668;
  const topW = spec.top_diameter_mm * scale;
  const botW = spec.bottom_diameter_mm * scale;
  const cupH = spec.height_mm * scale;
  const bottomT = spec.bottom_thickness_mm * scale;
  const leftTop = frontOx - topW / 2;
  const rightTop = frontOx + topW / 2;
  const leftBot = frontOx - botW / 2;
  const rightBot = frontOx + botW / 2;
  const topY = frontOy - cupH;

  const sectionOx = 468;
  const innerTopW = (spec.top_diameter_mm - spec.wall_thickness_mm * 2) * scale;
  const innerBotW = (spec.bottom_diameter_mm - spec.wall_thickness_mm * 2) * scale;
  const fillH = geo.fill_height_mm * scale;
  const fillY = frontOy - bottomT - fillH;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS.width}" height="${CANVAS.height}" viewBox="0 0 ${CANVAS.width} ${CANVAS.height}" role="img" aria-label="${escapeXml(spec.name)} 概念设定与工程规格卡" data-unit="product-spec@1" data-kind="cup-spec-sheet">`,
    `<rect x="0" y="0" width="${CANVAS.width}" height="${CANVAS.height}" fill="${surface}"/>`,
    `<rect x="24" y="24" width="1232" height="852" fill="${mutedSurface}" stroke="${border}" stroke-width="2" rx="18"/>`,
    `<rect x="40" y="40" width="1200" height="78" fill="${accent}" rx="12"/>`,
    text(64, 88, spec.name, accentInk, TITLE_SIZE, 700),
    text(1216, 78, "product-spec@1", accentInk, CAPTION_SIZE, 600, "end"),
    text(1216, 100, spec.positioning, accentInk, CAPTION_SIZE, 500, "end"),
    text(64, 148, spec.use_scene, muted, BODY_SIZE, 500),
    text(64, 176, "几何实算值用于图纸、规格卡与字幕；渲染预览说明不替代实测尺寸。", muted, CAPTION_SIZE, 500),
  ];

  parts.push(`<g data-role="front-view" id="slot-front-view">`);
  parts.push(text(176, 214, "正视 / mm", ink, BODY_SIZE, 700, "middle"));
  parts.push(`<polygon points="${leftBot},${frontOy} ${rightBot},${frontOy} ${rightTop},${topY} ${leftTop},${topY}" fill="${body}" stroke="${ink}" stroke-width="2"/>`);
  if (spec.handle) {
    const handleRx = (spec.handle.clearance_width_mm / 2 + spec.handle.thickness_mm / 2) * scale;
    const handleRy = (spec.handle.clearance_height_mm / 2 + spec.handle.thickness_mm / 2) * scale;
    const handleCx = frontOx + ((spec.top_diameter_mm + spec.bottom_diameter_mm) / 4 - 1.6) * scale;
    const handleCy = frontOy - cupH * 0.5;
    parts.push(`<ellipse cx="${handleCx}" cy="${handleCy}" rx="${handleRx}" ry="${handleRy}" fill="none" stroke="${handleColor}" stroke-width="${Math.max(6, spec.handle.thickness_mm * scale * 0.55)}"/>`);
  }
  let lidTop = topY;
  if (spec.lid) {
    const lidH = spec.lid.height_mm * scale;
    const lidW = (spec.top_diameter_mm + spec.lid.fit_clearance_mm * 2) * scale;
    lidTop = topY - lidH - 4;
    parts.push(`<rect x="${frontOx - lidW / 2}" y="${lidTop}" width="${lidW}" height="${lidH}" fill="${lidColor}" stroke="${ink}" stroke-width="2" rx="4"/>`);
  }
  parts.push(dimLine(leftBot - 28, frontOy, leftBot - 28, topY, accent));
  parts.push(text(leftBot - 36, (frontOy + topY) / 2, `${formatMm(geo.height_mm)} mm`, ink, CAPTION_SIZE, 600, "end"));
  parts.push(dimLine(leftTop, lidTop - 16, rightTop, lidTop - 16, accent));
  parts.push(text(frontOx, lidTop - 24, `口径 ${formatMm(geo.top_diameter_mm)} mm`, ink, CAPTION_SIZE, 600, "middle"));
  parts.push(dimLine(leftBot, frontOy + 18, rightBot, frontOy + 18, accent));
  parts.push(text(frontOx, frontOy + 40, `底径 ${formatMm(geo.bottom_diameter_mm)} mm`, ink, CAPTION_SIZE, 600, "middle"));
  parts.push(`</g>`);

  parts.push(`<g data-role="section-view" id="slot-section-view">`);
  parts.push(text(468, 214, "剖面 / mm", ink, BODY_SIZE, 700, "middle"));
  parts.push(`<polygon points="${sectionOx - botW / 2},${frontOy} ${sectionOx + botW / 2},${frontOy} ${sectionOx + topW / 2},${topY} ${sectionOx - topW / 2},${topY}" fill="${body}" stroke="${ink}" stroke-width="2"/>`);
  parts.push(`<polygon points="${sectionOx - innerBotW / 2},${frontOy - bottomT} ${sectionOx + innerBotW / 2},${frontOy - bottomT} ${sectionOx + innerTopW / 2},${topY} ${sectionOx - innerTopW / 2},${topY}" fill="${surface}" stroke="${ink}" stroke-width="1.5"/>`);
  parts.push(`<rect x="${sectionOx - innerBotW / 2}" y="${fillY}" width="${innerBotW}" height="${Math.max(2, frontOy - bottomT - fillY)}" fill="${accent}" fill-opacity="0.28"/>`);
  parts.push(dimLine(sectionOx + topW / 2 + 10, fillY, sectionOx + topW / 2 + 10, frontOy - bottomT, accent));
  parts.push(text(sectionOx + topW / 2 + 16, (fillY + frontOy - bottomT) / 2, `液面 ${formatMm(geo.fill_height_mm)} mm`, ink, CAPTION_SIZE, 600));
  parts.push(text(sectionOx, frontOy + 40, `壁厚 ${formatMm(geo.wall_thickness_mm)} mm · 底厚 ${formatMm(geo.bottom_thickness_mm)} mm`, ink, CAPTION_SIZE, 600, "middle"));
  parts.push(`</g>`);

  const tableX = 760;
  parts.push(`<g data-role="param-table" id="slot-param-table">`);
  parts.push(`<rect x="${tableX}" y="196" width="456" height="292" fill="${surface}" stroke="${border}" stroke-width="2" rx="12"/>`);
  parts.push(text(tableX + 20, 228, "关键参数（几何实算）", ink, BODY_SIZE, 700));
  const rows: [string, string][] = [
    ["标称容积", `${formatMl(geo.target_volume_ml)} ml`],
    ["实算容积", `${formatMl(geo.computed_volume_ml)} ml`],
    ["总高 / 口径 / 底径", `${formatMm(geo.height_mm)} / ${formatMm(geo.top_diameter_mm)} / ${formatMm(geo.bottom_diameter_mm)} mm`],
    ["壁厚 / 底厚", `${formatMm(geo.wall_thickness_mm)} / ${formatMm(geo.bottom_thickness_mm)} mm`],
    ["液面余量", `${formatMm(geo.fill_headspace_mm)} mm`],
  ];
  if (geo.handle) {
    rows.push(["把手净空高×宽", `${formatMm(geo.handle.clearance_height_mm)} × ${formatMm(geo.handle.clearance_width_mm)} mm`]);
  }
  if (geo.lid) {
    rows.push(["杯盖高 / 配合间隙", `${formatMm(geo.lid.height_mm)} / ${formatMm(geo.lid.fit_clearance_mm)} mm`]);
  }
  rows.forEach((row, index) => {
    const y = 258 + index * 28;
    parts.push(text(tableX + 20, y, row[0], muted, CAPTION_SIZE, 500));
    parts.push(text(tableX + 436, y, row[1], ink, CAPTION_SIZE, 700, "end"));
  });
  parts.push(`</g>`);

  parts.push(`<g data-role="palette" id="slot-palette">`);
  parts.push(`<rect x="${tableX}" y="504" width="456" height="168" fill="${surface}" stroke="${border}" stroke-width="2" rx="12"/>`);
  parts.push(text(tableX + 20, 534, `语义配色 · ${spec.appearance.token_preset}`, ink, BODY_SIZE, 700));
  const chips: [string, string][] = [
    ["杯身", body],
    ["把手", handleColor],
    ["杯盖", lidColor],
    ["强调", accent],
  ];
  chips.forEach((chip, index) => {
    const x = tableX + 20 + index * 108;
    parts.push(`<rect x="${x}" y="552" width="92" height="52" fill="${chip[1]}" stroke="${border}" stroke-width="1.5" rx="8"/>`);
    parts.push(text(x + 46, 628, chip[0], ink, CAPTION_SIZE, 600, "middle"));
  });
  parts.push(text(tableX + 20, 656, "配色引用语义 token，可替换预设，不锁定装饰风格。", muted, CAPTION_SIZE, 500));
  parts.push(`</g>`);

  parts.push(`<g data-role="bom-points" id="slot-bom-points">`);
  parts.push(`<rect x="64" y="728" width="672" height="124" fill="${surface}" stroke="${border}" stroke-width="2" rx="12"/>`);
  parts.push(text(84, 756, "卖点与物料", ink, BODY_SIZE, 700));
  spec.selling_points.slice(0, 3).forEach((point, index) => {
    parts.push(text(84, 782 + index * 20, `· ${point}`, ink, CAPTION_SIZE, 500));
  });
  parts.push(`</g>`);

  const bomLine = spec.bom.map(item => `${item.item}×${item.qty}`).join(" · ");
  const wrappedBom = wrapText(bomLine, 420, CAPTION_SIZE, 2, 80);
  parts.push(`<g data-role="compliance" id="slot-compliance">`);
  parts.push(`<rect x="${tableX}" y="688" width="456" height="164" fill="${surface}" stroke="${border}" stroke-width="2" rx="12"/>`);
  parts.push(text(tableX + 20, 716, "物料清单", ink, BODY_SIZE, 700));
  wrappedBom.lines.forEach((line, index) => {
    parts.push(text(tableX + 20, 746 + index * 22, line, ink, CAPTION_SIZE, 500));
  });
  const noteLines = wrapText(verification.annotations.render_preview.note, 416, CAPTION_SIZE, 2, 80).lines;
  noteLines.forEach((line, index) => {
    parts.push(text(tableX + 20, 792 + index * 22, line, muted, CAPTION_SIZE, 500));
  });
  parts.push(text(tableX + 20, 836, "合规边界：概念工程规格，非正式检测或量产放行依据。", muted, CAPTION_SIZE, 500));
  parts.push(`</g>`);

  parts.push(`</svg>`);
  return sanitizeSvg(parts.join(""));
}
