import type { ColorRole, DesignTokens, DesignUnit, LayoutSlot, VectorPrimitive } from "./contract.ts";
import { escapeXml } from "./text.ts";

function paint(tokens: DesignTokens, role: ColorRole): string {
  return tokens.colors[role];
}

function renderPrimitive(item: VectorPrimitive, tokens: DesignTokens): string {
  if (item.kind === "rect") {
    const stroke = item.strokeRole ? ` stroke="${paint(tokens, item.strokeRole)}" stroke-width="2"` : "";
    const rx = item.rx ? ` rx="${item.rx}"` : "";
    return `<rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" fill="${paint(tokens, item.fillRole)}"${stroke}${rx}/>`;
  }
  if (item.kind === "circle") {
    const stroke = item.strokeRole ? ` stroke="${paint(tokens, item.strokeRole)}" stroke-width="3"` : "";
    return `<circle cx="${item.cx}" cy="${item.cy}" r="${item.r}" fill="${paint(tokens, item.fillRole)}"${stroke}/>`;
  }
  if (item.kind === "line") {
    return `<line x1="${item.x1}" y1="${item.y1}" x2="${item.x2}" y2="${item.y2}" stroke="${paint(tokens, item.strokeRole)}" stroke-width="${item.strokeWidth}"/>`;
  }
  const stroke = item.strokeRole ? ` stroke="${paint(tokens, item.strokeRole)}" stroke-width="2"` : "";
  return `<polygon points="${item.points}" fill="${paint(tokens, item.fillRole)}"${stroke}/>`;
}

function renderSlot(slot: LayoutSlot, tokens: DesignTokens, extras: string, motif?: string): string {
  const weight = slot.role === "headline" ? 700 : 500;
  const texts = slot.lines.map(line =>
    `<text x="${line.x}" y="${line.y}" fill="${tokens.colors[slot.fillRole]}" font-family="${escapeXml(tokens.fontFamily)}" font-size="${slot.fontSize}" font-weight="${weight}">${escapeXml(line.text)}</text>`,
  ).join("");
  const motifAttr = slot.role === "visual-slot" && motif ? ` data-motif="${escapeXml(motif)}"` : "";
  return `<g data-role="${slot.role}" id="${slot.id}"${motifAttr}>${extras}${texts}</g>`;
}

export function renderDesignUnitSvg(unit: DesignUnit): string {
  const { canvas, tokens } = unit;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" data-unit="${unit.schema}" data-kind="${unit.kind}" data-aspect="${unit.aspect}">`,
    `<rect x="0" y="0" width="${canvas.width}" height="${canvas.height}" fill="${tokens.colors.surface}"/>`,
  ];

  for (const slot of unit.slots) {
    let extras = "";
    if (slot.role === "masthead") {
      extras = `<rect x="${slot.box.x}" y="${slot.box.y}" width="${slot.box.w}" height="${slot.box.h}" fill="${tokens.colors.accent}"/>`;
    }
    if (slot.role === "lower-third") {
      extras = `<rect x="${slot.box.x}" y="${slot.box.y}" width="${slot.box.w}" height="${slot.box.h}" fill="${tokens.colors.surfaceMuted}" stroke="${tokens.colors.border}" stroke-width="2"/>`;
    }
    if (slot.role === "visual-slot") {
      extras = unit.primitives.items.map(item => renderPrimitive(item, tokens)).join("");
    }
    if (slot.role === "points") {
      extras = slot.lines.map(line =>
        `<circle cx="${slot.box.x + 8}" cy="${line.y - slot.fontSize * 0.35}" r="4" fill="${tokens.colors.accent}"/>`,
      ).join("");
    }
    parts.push(renderSlot(slot, tokens, extras, unit.content.visualMotif));
  }

  parts.push("</svg>");
  return parts.join("");
}
