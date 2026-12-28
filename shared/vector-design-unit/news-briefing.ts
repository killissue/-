import {
  CANVAS_PRESETS,
  LAYOUT_ROLES,
  type AspectId,
  type CanvasPreset,
  type DesignTokens,
  type LayoutRole,
  type LayoutSlot,
  type NewsBriefingContent,
  type OverflowWarning,
  type Rect,
  type TypeRole,
  type VectorPrimitive,
  readabilityFloors,
  rectInside,
  rectsOverlap,
  safeBox,
} from "./contract.ts";
import { wrapText } from "./text.ts";

type SlotPlan = {
  role: LayoutRole;
  box: Rect;
  typeRole: TypeRole;
  fillRole: LayoutSlot["fillRole"];
  maxLines: number;
  maxChars: number;
  text: string;
};

function slotId(role: LayoutRole): string {
  return `slot-${role}`;
}

function plansFor(aspect: AspectId, canvas: CanvasPreset, content: NewsBriefingContent): SlotPlan[] {
  const safe = safeBox(canvas);
  const mastheadText = `${content.edition}  ·  ${content.category}`;
  const sourceText = `${content.source}  ·  ${content.timestamp}`;
  const pointsText = content.points.map((point, index) => `${index + 1}. ${point}`).join("\n");

  if (aspect === "16:9") {
    return [
      { role: "masthead", box: { x: safe.x, y: safe.y, w: safe.w, h: 52 }, typeRole: "secondary", fillRole: "accentInk", maxLines: 1, maxChars: 36, text: mastheadText },
      { role: "headline", box: { x: safe.x, y: 116, w: 700, h: 132 }, typeRole: "headline", fillRole: "ink", maxLines: 3, maxChars: 42, text: content.headline },
      { role: "summary", box: { x: safe.x, y: 252, w: 700, h: 96 }, typeRole: "body", fillRole: "inkMuted", maxLines: 3, maxChars: 90, text: content.summary },
      { role: "visual-slot", box: { x: 772, y: 116, w: 460, h: 344 }, typeRole: "caption", fillRole: "inkMuted", maxLines: 1, maxChars: 16, text: content.visualMotif },
      { role: "points", box: { x: safe.x, y: 360, w: 700, h: 196 }, typeRole: "secondary", fillRole: "ink", maxLines: 6, maxChars: 120, text: pointsText },
      { role: "lower-third", box: { x: safe.x, y: 580, w: 820, h: 60 }, typeRole: "secondary", fillRole: "ink", maxLines: 1, maxChars: 40, text: content.lowerThird },
      { role: "source", box: { x: 888, y: 580, w: 344, h: 60 }, typeRole: "secondary", fillRole: "inkMuted", maxLines: 2, maxChars: 36, text: sourceText },
    ];
  }

  if (aspect === "3:4") {
    return [
      { role: "masthead", box: { x: safe.x, y: safe.y, w: safe.w, h: 52 }, typeRole: "secondary", fillRole: "accentInk", maxLines: 1, maxChars: 28, text: mastheadText },
      { role: "headline", box: { x: safe.x, y: 126, w: safe.w, h: 168 }, typeRole: "headline", fillRole: "ink", maxLines: 3, maxChars: 36, text: content.headline },
      { role: "visual-slot", box: { x: safe.x, y: 310, w: safe.w, h: 280 }, typeRole: "caption", fillRole: "inkMuted", maxLines: 1, maxChars: 16, text: content.visualMotif },
      { role: "summary", box: { x: safe.x, y: 610, w: safe.w, h: 120 }, typeRole: "body", fillRole: "inkMuted", maxLines: 4, maxChars: 96, text: content.summary },
      { role: "points", box: { x: safe.x, y: 746, w: safe.w, h: 250 }, typeRole: "secondary", fillRole: "ink", maxLines: 8, maxChars: 140, text: pointsText },
      { role: "lower-third", box: { x: safe.x, y: 1016, w: safe.w, h: 56 }, typeRole: "secondary", fillRole: "ink", maxLines: 2, maxChars: 36, text: content.lowerThird },
      { role: "source", box: { x: safe.x, y: 1084, w: safe.w, h: 48 }, typeRole: "secondary", fillRole: "inkMuted", maxLines: 2, maxChars: 36, text: sourceText },
    ];
  }

  if (aspect === "9:16") {
    return [
      { role: "masthead", box: { x: safe.x, y: safe.y, w: safe.w, h: 48 }, typeRole: "secondary", fillRole: "accentInk", maxLines: 1, maxChars: 24, text: mastheadText },
      { role: "headline", box: { x: safe.x, y: 116, w: safe.w, h: 176 }, typeRole: "headline", fillRole: "ink", maxLines: 4, maxChars: 32, text: content.headline },
      { role: "visual-slot", box: { x: safe.x, y: 308, w: safe.w, h: 260 }, typeRole: "caption", fillRole: "inkMuted", maxLines: 1, maxChars: 16, text: content.visualMotif },
      { role: "summary", box: { x: safe.x, y: 584, w: safe.w, h: 128 }, typeRole: "body", fillRole: "inkMuted", maxLines: 4, maxChars: 80, text: content.summary },
      { role: "points", box: { x: safe.x, y: 728, w: safe.w, h: 268 }, typeRole: "secondary", fillRole: "ink", maxLines: 8, maxChars: 120, text: pointsText },
      { role: "lower-third", box: { x: safe.x, y: 1016, w: safe.w, h: 64 }, typeRole: "secondary", fillRole: "ink", maxLines: 2, maxChars: 28, text: content.lowerThird },
      { role: "source", box: { x: safe.x, y: 1096, w: safe.w, h: 56 }, typeRole: "secondary", fillRole: "inkMuted", maxLines: 2, maxChars: 32, text: sourceText },
    ];
  }

  return [
    { role: "masthead", box: { x: safe.x, y: safe.y, w: safe.w, h: 52 }, typeRole: "secondary", fillRole: "accentInk", maxLines: 1, maxChars: 32, text: mastheadText },
    { role: "headline", box: { x: safe.x, y: 126, w: safe.w, h: 150 }, typeRole: "headline", fillRole: "ink", maxLines: 3, maxChars: 36, text: content.headline },
    { role: "visual-slot", box: { x: safe.x, y: 292, w: 460, h: 300 }, typeRole: "caption", fillRole: "inkMuted", maxLines: 1, maxChars: 16, text: content.visualMotif },
    { role: "summary", box: { x: 534, y: 292, w: 492, h: 300 }, typeRole: "body", fillRole: "inkMuted", maxLines: 8, maxChars: 110, text: content.summary },
    { role: "points", box: { x: safe.x, y: 612, w: safe.w, h: 250 }, typeRole: "secondary", fillRole: "ink", maxLines: 8, maxChars: 140, text: pointsText },
    { role: "lower-third", box: { x: safe.x, y: 882, w: safe.w, h: 56 }, typeRole: "secondary", fillRole: "ink", maxLines: 2, maxChars: 40, text: content.lowerThird },
    { role: "source", box: { x: safe.x, y: 950, w: safe.w, h: 48 }, typeRole: "secondary", fillRole: "inkMuted", maxLines: 2, maxChars: 40, text: sourceText },
  ];
}

function layoutSlot(plan: SlotPlan, tokens: DesignTokens, canvas: CanvasPreset): { slot: LayoutSlot; warnings: OverflowWarning[] } {
  const floors = readabilityFloors(canvas);
  const fontSize = Math.max(tokens.type[plan.typeRole], floors.secondary);
  const pad = 12;
  const maxWidth = Math.max(24, plan.box.w - pad * 2);
  const chunks = plan.text.split("\n");
  const warnings: OverflowWarning[] = [];
  const lines: LayoutSlot["lines"] = [];
  let lineBudget = plan.maxLines;
  let charBudget = plan.maxChars;
  let y = plan.box.y + pad + fontSize;

  for (const chunk of chunks) {
    const wrapped = wrapText(chunk, maxWidth, fontSize, lineBudget, charBudget);
    for (const line of wrapped.lines) {
      lines.push({ text: line, x: plan.box.x + pad, y });
      y += fontSize * 1.28;
    }
    lineBudget -= wrapped.lines.length;
    charBudget -= wrapped.charCount;
    if (wrapped.overflow) {
      warnings.push({
        slot: plan.role,
        code: wrapped.charCount > plan.maxChars ? "char-budget" : "line-budget",
        message: `${plan.role} 超出文字预算，未静默裁切`,
        used: wrapped.charCount,
        budget: plan.maxChars,
        leftover: wrapped.leftover,
      });
    }
  }

  const textBottom = lines.length ? lines[lines.length - 1]!.y + fontSize * 0.3 : plan.box.y;
  if (textBottom > plan.box.y + plan.box.h + 0.5) {
    warnings.push({
      slot: plan.role,
      code: "slot-overflow",
      message: `${plan.role} 文字超出槽位高度`,
      used: textBottom,
      budget: plan.box.y + plan.box.h,
    });
  }

  return {
    slot: {
      role: plan.role,
      id: slotId(plan.role),
      box: plan.box,
      lines: plan.role === "visual-slot" ? [] : lines,
      fontSize,
      typeRole: plan.typeRole,
      fillRole: plan.fillRole,
      budget: { maxLines: plan.maxLines, maxChars: plan.maxChars, maxWidth },
    },
    warnings,
  };
}

function motifPrimitives(motif: NewsBriefingContent["visualMotif"], box: Rect): VectorPrimitive[] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const items: VectorPrimitive[] = [
    { kind: "rect", x: box.x, y: box.y, w: box.w, h: box.h, fillRole: "surfaceMuted", strokeRole: "border", rx: 8 },
  ];
  if (motif === "bars") {
    const heights = [0.38, 0.62, 0.48, 0.78, 0.54];
    const gap = box.w * 0.06;
    const barW = (box.w - gap * 6) / 5;
    heights.forEach((ratio, index) => {
      const h = box.h * ratio * 0.7;
      items.push({
        kind: "rect",
        x: box.x + gap + index * (barW + gap),
        y: box.y + box.h - gap - h,
        w: barW,
        h,
        fillRole: index === 3 ? "accent" : "signal",
      });
    });
  } else if (motif === "orbit") {
    items.push({ kind: "circle", cx, cy, r: Math.min(box.w, box.h) * 0.28, fillRole: "surface", strokeRole: "accent" });
    items.push({ kind: "circle", cx, cy, r: Math.min(box.w, box.h) * 0.12, fillRole: "accent" });
    items.push({ kind: "circle", cx: cx + box.w * 0.22, cy: cy - box.h * 0.16, r: 10, fillRole: "signal" });
  } else if (motif === "grid") {
    for (let i = 1; i < 4; i++) {
      items.push({ kind: "line", x1: box.x + (box.w * i) / 4, y1: box.y + 16, x2: box.x + (box.w * i) / 4, y2: box.y + box.h - 16, strokeRole: "border", strokeWidth: 2 });
      items.push({ kind: "line", x1: box.x + 16, y1: box.y + (box.h * i) / 4, x2: box.x + box.w - 16, y2: box.y + (box.h * i) / 4, strokeRole: "border", strokeWidth: 2 });
    }
    items.push({ kind: "rect", x: cx - 28, y: cy - 28, w: 56, h: 56, fillRole: "accent" });
  } else if (motif === "pulse") {
    items.push({ kind: "circle", cx, cy, r: Math.min(box.w, box.h) * 0.32, fillRole: "surface", strokeRole: "border" });
    items.push({ kind: "circle", cx, cy, r: Math.min(box.w, box.h) * 0.22, fillRole: "surfaceMuted", strokeRole: "accent" });
    items.push({ kind: "circle", cx, cy, r: Math.min(box.w, box.h) * 0.1, fillRole: "signal" });
  } else {
    items.push({ kind: "polygon", points: `${box.x + 24},${box.y + box.h - 24} ${cx},${box.y + 28} ${cx},${box.y + box.h - 24}`, fillRole: "accent" });
    items.push({ kind: "polygon", points: `${cx},${box.y + 28} ${box.x + box.w - 24},${box.y + box.h - 24} ${cx},${box.y + box.h - 24}`, fillRole: "signal" });
  }
  return items;
}

export function layoutNewsBriefing(aspect: AspectId, content: NewsBriefingContent, tokens: DesignTokens): {
  canvas: CanvasPreset;
  slots: LayoutSlot[];
  primitives: VectorPrimitive[];
  overflowWarnings: OverflowWarning[];
} {
  const canvas = CANVAS_PRESETS[aspect];
  const safe = safeBox(canvas);
  const plans = plansFor(aspect, canvas, content);
  const slots: LayoutSlot[] = [];
  const overflowWarnings: OverflowWarning[] = [];

  for (const plan of plans) {
    if (!rectInside(plan.box, { x: 0, y: 0, w: canvas.width, h: canvas.height })) {
      overflowWarnings.push({
        slot: plan.role,
        code: "slot-overflow",
        message: `${plan.role} 超出画布`,
        used: plan.box.x + plan.box.w,
        budget: canvas.width,
      });
    }
    if (!rectInside(plan.box, safe) && plan.role !== "masthead") {
      overflowWarnings.push({
        slot: plan.role,
        code: "slot-overflow",
        message: `${plan.role} 超出安全区`,
        used: plan.box.y + plan.box.h,
        budget: safe.y + safe.h,
      });
    }
    const laid = layoutSlot(plan, tokens, canvas);
    slots.push(laid.slot);
    overflowWarnings.push(...laid.warnings);
  }

  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i]!;
      const b = slots[j]!;
      if (rectsOverlap(a.box, b.box)) {
        overflowWarnings.push({
          slot: a.role,
          code: "collision",
          message: `${a.role} 与 ${b.role} 槽位重叠`,
          used: 1,
          budget: 0,
        });
      }
    }
  }

  const visual = slots.find(slot => slot.role === "visual-slot")!;
  const ordered = LAYOUT_ROLES.map(role => slots.find(slot => slot.role === role)!);
  return { canvas, slots: ordered, primitives: motifPrimitives(content.visualMotif, visual.box), overflowWarnings };
}

export const SAMPLE_NEWS_BRIEFING: NewsBriefingContent = {
  edition: "晨间播报",
  category: "科技",
  headline: "矢量设计单元接入工作台",
  summary: "同一份新闻数据可输出封面、竖屏卡片与视频画幅，结构层不锁定皮肤。",
  points: ["语义槽位可被静帧与动画分别定位", "色板与字体层级可热替换", "导出前检查对比度与文字溢出"],
  visualMotif: "orbit",
  lowerThird: "Forma 设计系统 · 参考样张",
  source: "Forma Lab",
  timestamp: "2026-12-28 21:00",
};
