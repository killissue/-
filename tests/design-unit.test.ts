import { expect, test } from "bun:test";
import {
  ASPECT_IDS,
  CANVAS_PRESETS,
  LAYOUT_ROLES,
  SAMPLE_NEWS_BRIEFING,
  TOKEN_PRESETS,
  createDesignUnit,
  inspectSvg,
  renderDesignUnitSvg,
  resolveTokens,
  sanitizeSvg,
  swapDesignTokens,
  validateDesignUnit,
  type DesignTokens,
} from "../shared/vector-design-unit/index.ts";

const SAFE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect x="0" y="0" width="1280" height="720" fill="#F7F1E6"/></svg>`;

function rolesOf(svg: string): string[] {
  return [...svg.matchAll(/data-role="([^"]+)"/g)].map(match => match[1]!);
}

test("SVG sanitizer rejects script, events, foreignObject, XXE, external images and javascript URLs", () => {
  const attacks = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><script>alert(1)</script></svg>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10" onload="alert(1)"></svg>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><foreignObject width="10" height="10"></foreignObject></svg>`,
    `<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"></svg>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><image href="https://evil.example/x.png"/></svg>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><use href="javascript:alert(1)"/></svg>`,
  ];
  for (const svg of attacks) {
    expect(inspectSvg(svg).ok).toBe(false);
    expect(() => sanitizeSvg(svg)).toThrow();
  }
  expect(sanitizeSvg(SAFE_SVG)).toContain("viewBox=\"0 0 1280 720\"");
});

test("SVG sanitizer rejects external url() paints and numeric-entity dangerous URIs", () => {
  const attacks = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><rect width="10" height="10" fill="url(https://evil.example/x.svg#a)"/></svg>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><rect width="10" height="10" clip-path="url(https://evil.example/clip.svg#c)"/></svg>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><use href="&#106;avascript:alert(1)"/></svg>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><use href="&#x6a;avascript:alert(1)"/></svg>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><rect width="10" height="10" fill="url(&#104;ttps://evil.example/x.svg#a)"/></svg>`,
  ];
  for (const svg of attacks) {
    expect(inspectSvg(svg).ok).toBe(false);
    expect(() => sanitizeSvg(svg)).toThrow();
  }
  const localPaint = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><rect width="10" height="10" fill="url(#grad)"/></svg>`;
  expect(inspectSvg(localPaint).ok).toBe(true);
});

test("legitimate news copy with localhost, loopback and equals signs still sanitizes", () => {
  const unit = createDesignUnit({
    content: {
      ...SAMPLE_NEWS_BRIEFING,
      headline: "服务仍监听 localhost",
      summary: "探测地址 127.0.0.1 且 one = 1 仍应通过消毒",
      source: "Lab localhost",
    },
  });
  const svg = renderDesignUnitSvg(unit);
  expect(svg).toContain("localhost");
  expect(svg).toContain("127.0.0.1");
  expect(svg).toContain("one = 1");
  expect(inspectSvg(svg).ok).toBe(true);
  expect(validateDesignUnit(svg).ok).toBe(true);
});

test("dynamic news text is XML-escaped in SVG output", () => {
  const unit = createDesignUnit({
    content: {
      ...SAMPLE_NEWS_BRIEFING,
      headline: `<script>&"'标题`,
      source: `A&B <Lab>`,
    },
  });
  const svg = renderDesignUnitSvg(unit);
  expect(svg).not.toContain("<script>");
  expect(svg).toContain("&lt;script&gt;");
  expect(svg).toContain("&amp;");
  expect(svg).toContain("&quot;");
  expect(svg).toContain("&apos;");
  expect(svg).toContain("A&amp;B &lt;Lab&gt;");
  expect(validateDesignUnit(svg).ok).toBe(true);
});

test("WCAG contrast validator fails low-contrast tokens and passes shipped presets", () => {
  for (const preset of Object.values(TOKEN_PRESETS)) {
    const unit = createDesignUnit({ tokens: preset, content: SAMPLE_NEWS_BRIEFING });
    const result = validateDesignUnit(unit);
    expect(result.diagnostics.filter(item => item.code === "contrast-fail")).toEqual([]);
    expect(result.ok).toBe(true);
  }
  const low: DesignTokens = {
    ...TOKEN_PRESETS["editorial-paper"],
    id: "low-contrast",
    label: "low contrast fixture",
    colors: {
      ...TOKEN_PRESETS["editorial-paper"].colors,
      ink: "#D9D0C4",
      inkMuted: "#CFC6BA",
      surface: "#F7F1E6",
      accent: "#F3C1C1",
      accentInk: "#F7DADA",
    },
  };
  const failed = validateDesignUnit(createDesignUnit({ tokens: low, content: SAMPLE_NEWS_BRIEFING }));
  expect(failed.ok).toBe(false);
  expect(failed.diagnostics.some(item => item.code === "contrast-fail")).toBe(true);
  expect(failed.diagnostics.some(item => item.message.includes("ink/surfaceMuted") || item.path === "tokens.colors.ink")).toBe(true);
});

test("custom token font sizes are preserved and undersized type fails validation", () => {
  const tiny: DesignTokens = {
    ...TOKEN_PRESETS["editorial-paper"],
    id: "tiny-type",
    label: "undersized custom type",
    type: { display: 10, headline: 10, title: 9, body: 9, secondary: 8, caption: 7 },
  };
  const unit = createDesignUnit({ tokens: tiny, content: SAMPLE_NEWS_BRIEFING, aspect: "16:9" });
  expect(unit.tokens.type).toEqual(tiny.type);
  const result = validateDesignUnit(unit);
  expect(result.ok).toBe(false);
  expect(result.diagnostics.some(item => item.code === "type-hard-floor" || item.code === "type-secondary-floor")).toBe(true);
});

test("prototype keys are rejected as unknown token preset names", () => {
  for (const key of ["toString", "constructor", "__proto__", "valueOf", "hasOwnProperty"]) {
    expect(() => resolveTokens(key)).toThrow("未知的语义色板预设");
  }
});

test("text budget and overflow detection catch overly long headlines and points", () => {
  const longHeadline = createDesignUnit({
    content: {
      ...SAMPLE_NEWS_BRIEFING,
      headline: "这是一条非常长的新闻标题需要被检测溢出而不能静默裁切还要再加一些字",
    },
  });
  expect(longHeadline.overflowWarnings.some(item => item.slot === "headline")).toBe(true);
  expect(validateDesignUnit(longHeadline).ok).toBe(false);

  const longPoints = createDesignUnit({
    content: {
      ...SAMPLE_NEWS_BRIEFING,
      points: [
        "第一条要点写得很长很长很长很长很长很长很长很长需要换行检测",
        "第二条要点同样写得很长很长很长很长很长很长很长很长需要换行",
        "第三条要点继续写得很长很长很长很长很长很长很长很长避免漏检",
        "第四条要点仍然写得很长很长很长很长很长很长很长很长超出预算",
        "第五条要点还在写得很长很长很长很长很长很长很长很长继续堆叠",
        "第六条要点最后写得很长很长很长很长很长很长很长很长触发溢出",
      ],
    },
  });
  expect(longPoints.overflowWarnings.some(item => item.slot === "points")).toBe(true);
});

test("complexity and size caps reject oversized or overly dense SVG", () => {
  const huge = `${SAFE_SVG}${" ".repeat(300_000)}`;
  expect(inspectSvg(huge).diagnostics.some(item => item.code === "svg-max-bytes")).toBe(true);

  const nodes = Array.from({ length: 1300 }, (_, index) => `<rect x="${index % 40}" y="0" width="1" height="1" fill="#000000"/>`).join("");
  const dense = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">${nodes}</svg>`;
  expect(inspectSvg(dense).diagnostics.some(item => item.code === "svg-max-nodes")).toBe(true);

  const filters = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><filter id="a"><feTurbulence type="fractalNoise"/></filter><filter id="b"><feGaussianBlur stdDeviation="2"/></filter></svg>`;
  expect(inspectSvg(filters).ok).toBe(false);
});

test("token hot-swap keeps identical data-role groups and rethemes colors", () => {
  const base = createDesignUnit({ tokens: "editorial-paper", content: SAMPLE_NEWS_BRIEFING, aspect: "16:9" });
  const swapped = swapDesignTokens(base, "tech-slate");
  const a = renderDesignUnitSvg(base);
  const b = renderDesignUnitSvg(swapped);
  expect(rolesOf(a)).toEqual([...LAYOUT_ROLES]);
  expect(rolesOf(b)).toEqual(rolesOf(a));
  expect(base.slots.map(slot => slot.box)).toEqual(swapped.slots.map(slot => slot.box));
  expect(a).toContain(TOKEN_PRESETS["editorial-paper"].colors.surface);
  expect(b).toContain(TOKEN_PRESETS["tech-slate"].colors.surface);
  expect(a).not.toContain(TOKEN_PRESETS["tech-slate"].colors.surface);
  expect(validateDesignUnit(swapped).ok).toBe(true);
});

test("news-briefing renders 16:9, 3:4, 9:16 and 1:1 with viewBox, safe margins and semantic slots", () => {
  for (const aspect of ASPECT_IDS) {
    const unit = createDesignUnit({ aspect, content: SAMPLE_NEWS_BRIEFING, tokens: "breaking-contrast" });
    const canvas = CANVAS_PRESETS[aspect];
    const svg = renderDesignUnitSvg(unit);
    expect(unit.canvas).toEqual(canvas);
    expect(canvas.margin).toBeGreaterThanOrEqual(48);
    expect(svg).toContain(`viewBox="0 0 ${canvas.width} ${canvas.height}"`);
    expect(svg).toContain(`width="${canvas.width}"`);
    expect(svg).toContain(`height="${canvas.height}"`);
    expect(rolesOf(svg)).toEqual([...LAYOUT_ROLES]);
    expect(new Set(rolesOf(svg)).size).toBe(LAYOUT_ROLES.length);
    for (const slot of unit.slots) {
      expect(slot.box.x).toBeGreaterThanOrEqual(canvas.margin);
      expect(slot.box.y).toBeGreaterThanOrEqual(canvas.margin);
      expect(slot.box.x + slot.box.w).toBeLessThanOrEqual(canvas.width - canvas.margin);
      expect(slot.box.y + slot.box.h).toBeLessThanOrEqual(canvas.height - canvas.margin);
      expect(slot.fontSize).toBeGreaterThanOrEqual(18 * Math.min(canvas.width, canvas.height) / 720 - 0.01);
    }
    expect(validateDesignUnit(unit).ok).toBe(true);
    expect(unit.overflowWarnings).toEqual([]);
    expect(svg).toContain(`data-motif="${SAMPLE_NEWS_BRIEFING.visualMotif}"`);
    expect(svg).not.toMatch(/<text[^>]*>\s*(bars|orbit|grid|pulse|split)\s*<\/text>/);
    const visual = svg.match(/<g data-role="visual-slot"[^>]*>[\s\S]*?<\/g>/)?.[0] ?? "";
    expect(visual).not.toContain("<text");
  }
});
