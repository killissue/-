import type { Diagnostic } from "./contract.ts";

export const SVG_LIMITS = {
  maxBytes: 256_000,
  maxNodes: 1_200,
  maxPaths: 240,
  maxFilters: 1,
  maxFilterPrimitives: 3,
} as const;

const ALLOWED_TAGS = new Set([
  "svg", "g", "defs", "title", "desc", "rect", "circle", "ellipse", "line",
  "polyline", "polygon", "path", "text", "tspan", "clippath", "lineargradient",
  "radialgradient", "stop", "marker", "use", "filter",
  "fegaussianblur", "feoffset", "feblend", "femerge", "femergenode", "fecolormatrix",
]);

const HEAVY_FILTERS = new Set([
  "feturbulence", "fedisplacementmap", "feconvolvematrix", "fediffuselighting",
  "fespecularlighting", "feimage", "femorphology",
]);

const ALLOWED_ATTRS = new Set([
  "id", "data-role", "data-kind", "data-unit", "data-aspect",
  "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry",
  "width", "height", "viewbox", "preserveaspectratio",
  "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray",
  "opacity", "fill-opacity", "stroke-opacity", "transform", "clip-path",
  "d", "points", "font-family", "font-size", "font-weight", "text-anchor",
  "dominant-baseline", "letter-spacing", "dx", "dy", "href", "xlink:href",
  "offset", "stop-color", "stop-opacity", "gradientunits", "gradienttransform",
  "markerwidth", "markerheight", "refx", "refy", "orient",
  "xmlns", "xmlns:xlink", "role", "aria-label",
  "filterunits", "primitiveunits", "in", "in2", "result", "stddeviation",
  "values", "type", "mode",
]);

const FORBIDDEN_URI = /(?:javascript:|data:text\/html|data:image\/svg|vbscript:|file:)/i;
const EXTERNAL_REF = /^(?:https?:|\/\/|\\\\|[a-zA-Z]:[\\/]|\/)/;
const HOST_LEAK = /(?:\/Users\/|\/home\/|\/var\/|\\\\|[A-Za-z]:\\|file:\/\/|localhost|127\.0\.0\.1)/i;

export type SanitizeResult = {
  ok: boolean;
  svg: string;
  diagnostics: Diagnostic[];
};

function fail(diagnostics: Diagnostic[], code: string, message: string, path?: string): void {
  diagnostics.push({ code, severity: "error", message, path });
}

function decodeCodePoint(raw: string, radix: number): string | undefined {
  const code = Number.parseInt(raw, radix);
  if (!Number.isInteger(code) || code < 0 || code > 0x10FFFF) return undefined;
  try {
    return String.fromCodePoint(code);
  } catch {
    return undefined;
  }
}

function decodeAttr(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (match, hex: string) => decodeCodePoint(hex, 16) ?? match)
    .replace(/&#([0-9]+);/g, (match, dec: string) => decodeCodePoint(dec, 10) ?? match)
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

const LOCAL_URL_REF = /^url\(\s*#[-A-Za-z0-9_.:]+\s*\)$/i;

function checkUrlFunction(value: string, diagnostics: Diagnostic[], attr: string): void {
  if (!/url\(/i.test(value)) return;
  if (!LOCAL_URL_REF.test(value.trim())) {
    fail(diagnostics, "svg-external-url", `url() 只允许文档内 #id 引用：${attr}`, attr);
  }
}

type ParsedAttr = { name: string; value: string };

function parseAttributes(raw: string, diagnostics: Diagnostic[]): ParsedAttr[] {
  const attrs: ParsedAttr[] = [];
  const cleaned = raw.replace(/\/\s*$/, "");
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(cleaned))) {
    const name = match[1]!;
    const value = decodeAttr(match[2] ?? match[3] ?? match[4] ?? "");
    attrs.push({ name, value });
  }
  if (cleaned.includes("<")) fail(diagnostics, "svg-attr-parse", "属性区含有非法标记");
  return attrs;
}

function checkUri(value: string, diagnostics: Diagnostic[], attr: string): void {
  const trimmed = value.trim();
  if (!trimmed) return;
  if (FORBIDDEN_URI.test(trimmed) || /^\s*javascript:/i.test(trimmed)) {
    fail(diagnostics, "svg-forbidden-uri", `禁止的 URI：${attr}`, attr);
  }
  if (EXTERNAL_REF.test(trimmed) && !trimmed.startsWith("#")) {
    fail(diagnostics, "svg-external-ref", `禁止外部或本地路径引用：${attr}`, attr);
  }
}

export function inspectSvg(svg: string): SanitizeResult {
  const diagnostics: Diagnostic[] = [];
  if (typeof svg !== "string" || !svg.trim()) {
    fail(diagnostics, "svg-empty", "SVG 为空");
    return { ok: false, svg: "", diagnostics };
  }
  const bytes = new TextEncoder().encode(svg).length;
  if (bytes > SVG_LIMITS.maxBytes) {
    fail(diagnostics, "svg-max-bytes", `SVG 超过 ${SVG_LIMITS.maxBytes} 字节上限`, undefined);
    diagnostics[diagnostics.length - 1]!.evidence = { bytes, max: SVG_LIMITS.maxBytes };
  }
  if (/<!DOCTYPE/i.test(svg) || /<!ENTITY/i.test(svg) || /<!\[CDATA\[/i.test(svg)) {
    fail(diagnostics, "svg-xxe", "禁止 DOCTYPE / ENTITY / CDATA");
  }
  if (/<\?xml-stylesheet/i.test(svg) || /<\?/.test(svg.replace(/<\?xml\b[^?]*\?>/i, ""))) {
    fail(diagnostics, "svg-pi", "禁止处理指令");
  }
  if (/<!--/.test(svg)) fail(diagnostics, "svg-comment", "禁止注释节点");
  if (/<script\b/i.test(svg) || /<\/script>/i.test(svg)) fail(diagnostics, "svg-script", "禁止 <script>");
  if (/<foreignObject\b/i.test(svg)) fail(diagnostics, "svg-foreignobject", "禁止 <foreignObject>");
  if (/<(?:iframe|object|embed|link|meta|base)\b/i.test(svg)) fail(diagnostics, "svg-embed", "禁止嵌入或宿主标签");
  if (FORBIDDEN_URI.test(svg)) fail(diagnostics, "svg-forbidden-uri", "禁止 javascript: / data:text/html / file: URI");

  const tagRe = /<\/?([A-Za-z][\w:.-]*)\b([^>]*)\/?>/g;
  let match: RegExpExecArray | null;
  let nodes = 0;
  let paths = 0;
  let filters = 0;
  let filterPrimitives = 0;
  let sawSvg = false;
  let viewBox: string | undefined;
  let width: string | undefined;
  let height: string | undefined;

  while ((match = tagRe.exec(svg))) {
    const raw = match[0];
    const name = match[1]!.toLowerCase();
    const closing = raw.startsWith("</");
    if (closing) continue;
    nodes += 1;
    if (name === "path") paths += 1;
    if (name === "filter") filters += 1;
    if (name.startsWith("fe")) filterPrimitives += 1;
    if (HEAVY_FILTERS.has(name)) fail(diagnostics, "svg-heavy-filter", `禁止重滤镜 <${name}>`);
    if (!ALLOWED_TAGS.has(name)) fail(diagnostics, "svg-tag", `不允许的标签 <${name}>`);
    const attrs = parseAttributes(match[2] ?? "", diagnostics);
    for (const attr of attrs) {
      const attrName = attr.name.toLowerCase();
      if (attrName.startsWith("on")) fail(diagnostics, "svg-event-attr", `禁止事件属性 ${attr.name}`);
      if (attrName === "style") fail(diagnostics, "svg-style-attr", "禁止 style 属性，改用表现属性与语义 token");
      if (!ALLOWED_ATTRS.has(attrName) && !attrName.startsWith("data-")) {
        fail(diagnostics, "svg-attr", `不允许的属性 ${attr.name}`);
      }
      if (attrName === "href" || attrName === "xlink:href") {
        const href = attr.value.trim();
        if (!/^#[A-Za-z][\w:.-]*$/.test(href)) {
          fail(diagnostics, "svg-external-ref", "href 只允许文档内 #fragment");
        }
        checkUri(href, diagnostics, attrName);
      } else if (attrName === "xmlns" || attrName === "xmlns:xlink") {
        if (attr.value !== "http://www.w3.org/2000/svg" && attr.value !== "http://www.w3.org/1999/xlink") {
          fail(diagnostics, "svg-xmlns", "只允许标准 SVG / XLink 命名空间");
        }
      } else {
        checkUri(attr.value, diagnostics, attrName);
      }
      checkUrlFunction(attr.value, diagnostics, attrName);
      if (HOST_LEAK.test(attr.value)) fail(diagnostics, "svg-host-leak", `属性 ${attr.name} 含宿主路径`);
    }
    if (name === "svg" && !sawSvg) {
      sawSvg = true;
      viewBox = attrs.find(attr => attr.name.toLowerCase() === "viewbox")?.value;
      width = attrs.find(attr => attr.name.toLowerCase() === "width")?.value;
      height = attrs.find(attr => attr.name.toLowerCase() === "height")?.value;
    }
  }

  if (!sawSvg) fail(diagnostics, "svg-root", "缺少 <svg> 根节点");
  if (!viewBox || !/^0 0 \d+(?:\.\d+)? \d+(?:\.\d+)?$/.test(viewBox.trim())) {
    fail(diagnostics, "svg-viewbox", "需要规范化 viewBox=\"0 0 W H\"");
  } else if (width && height) {
    const parts = viewBox.trim().split(/\s+/);
    if (parts[2] !== String(Number(width)) || parts[3] !== String(Number(height))) {
      fail(diagnostics, "svg-viewbox-mismatch", "viewBox 须与 width/height 一致");
    }
  }
  if (nodes > SVG_LIMITS.maxNodes) {
    fail(diagnostics, "svg-max-nodes", `节点数 ${nodes} 超过上限 ${SVG_LIMITS.maxNodes}`);
  }
  if (paths > SVG_LIMITS.maxPaths) {
    fail(diagnostics, "svg-max-paths", `path 数 ${paths} 超过上限 ${SVG_LIMITS.maxPaths}`);
  }
  if (filters > SVG_LIMITS.maxFilters || filterPrimitives > SVG_LIMITS.maxFilterPrimitives) {
    fail(diagnostics, "svg-filter-guard", "滤镜数量或复杂度超过上限");
  }

  const textNodes = svg.replace(/<[^>]+>/g, "");
  if (/[<>]/.test(textNodes)) fail(diagnostics, "svg-unescaped-text", "文本节点含有未转义标记");

  const ok = diagnostics.every(item => item.severity !== "error");
  return { ok, svg: ok ? normalizeSvg(svg) : svg, diagnostics };
}

export function normalizeSvg(svg: string): string {
  return svg.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim() + "\n";
}

export function sanitizeSvg(svg: string): string {
  const result = inspectSvg(svg);
  if (!result.ok) {
    const message = result.diagnostics.filter(item => item.severity === "error").map(item => item.message).join("；");
    throw new Error(message || "SVG 未通过安全校验");
  }
  return result.svg;
}
