#!/usr/bin/env bun
// Render a design-unit@1 news-briefing to normalized SVG and validate it.
// Usage:
//   bun scripts/render-design-unit.mjs [--aspect 16:9] [--preset editorial-paper] [--input file.json] [--out work/news.svg]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import {
  ASPECT_IDS,
  SAMPLE_NEWS_BRIEFING,
  TOKEN_PRESET_IDS,
  createDesignUnit,
  renderDesignUnitSvg,
  validateDesignUnit,
} from "../shared/vector-design-unit/index.ts";

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return fallback;
}

function resolveInsideCwd(requested) {
  const cwd = process.cwd();
  const resolved = resolve(cwd, requested);
  const rel = relative(cwd, resolved);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    console.error("输出路径必须位于当前工作目录内");
    process.exit(1);
  }
  return { resolved, rel };
}

const aspect = arg("--aspect", "16:9");
const preset = arg("--preset", "editorial-paper");
const inputPath = arg("--input", "");
const output = resolveInsideCwd(arg("--out", "work/design-unit-news-briefing.svg"));

if (!ASPECT_IDS.includes(aspect)) {
  console.error("未知画幅，可用：" + ASPECT_IDS.join(", "));
  process.exit(1);
}
if (!TOKEN_PRESET_IDS.includes(preset)) {
  console.error("未知色板预设，可用：" + TOKEN_PRESET_IDS.join(", "));
  process.exit(1);
}

const content = inputPath
  ? JSON.parse(readFileSync(resolve(process.cwd(), inputPath), "utf8"))
  : SAMPLE_NEWS_BRIEFING;

const unit = createDesignUnit({ kind: "news-briefing", aspect, tokens: preset, content });
const validation = validateDesignUnit(unit);
if (!validation.ok) {
  console.error(JSON.stringify(validation.diagnostics.filter(item => item.severity === "error"), null, 2));
  process.exit(1);
}
const svg = renderDesignUnitSvg(unit);
mkdirSync(dirname(output.resolved), { recursive: true });
writeFileSync(output.resolved, svg);
console.log(JSON.stringify({
  ok: true,
  schema: unit.schema,
  kind: unit.kind,
  aspect: unit.aspect,
  preset,
  out: output.rel,
  slots: unit.slots.map(slot => slot.role),
  bytes: Buffer.byteLength(svg, "utf8"),
}, null, 2));
