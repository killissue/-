#!/usr/bin/env node
// Read-only capability audit: wired claims, declared dependencies, maturity, catalog retrieval coverage.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const declaredNpm = new Set([
  ...Object.keys(pkg.dependencies ?? {}),
  ...Object.keys(pkg.devDependencies ?? {}),
  ...Object.keys(pkg.optionalDependencies ?? {}),
]);

function loadManifests(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(name => name.endsWith(".json"))
    .map(name => {
      const file = resolve(dir, name);
      return { file, manifest: JSON.parse(readFileSync(file, "utf8")) };
    });
}

function maturityOf(manifest) {
  const faces = Array.isArray(manifest.interfaces) ? manifest.interfaces.map(item => item?.face).filter(Boolean) : [];
  if (manifest.kind === "skill" || faces.includes("skill")) return "skill-doc";
  if (Array.isArray(manifest.contracts) && manifest.contracts.length && (faces.includes("cli") || faces.includes("module") || faces.includes("file") || manifest.status === "wired")) {
    return "chained";
  }
  return "tool-only";
}

function declaredRequires(manifest) {
  const npm = Array.isArray(manifest.requires?.npm) ? manifest.requires.npm.filter(item => typeof item === "string") : [];
  const python = Array.isArray(manifest.requires?.python) ? manifest.requires.python.filter(item => typeof item === "string") : [];
  const packs = Array.isArray(manifest.requires?.packs) ? manifest.requires.packs.filter(item => typeof item === "string") : [];
  return { npm, python, packs };
}

const shared = loadManifests(resolve(root, "shared/capabilities"));
const scripts = loadManifests(resolve(root, "scripts/capabilities"));
const bySlug = new Map();
for (const row of [...scripts, ...shared]) {
  if (row.manifest?.slug) bySlug.set(row.manifest.slug, row);
}

const capabilities = [...bySlug.values()].map(({ file, manifest }) => {
  const requires = declaredRequires(manifest);
  const missing = requires.npm.filter(name => !declaredNpm.has(name) && !existsSync(resolve(root, "node_modules", name, "package.json")));
  const falselyWired = manifest.status === "wired" && missing.length > 0;
  return {
    slug: manifest.slug,
    status: manifest.status ?? "registered-manual",
    maturity: maturityOf(manifest),
    requires,
    missing_dependencies: missing,
    falsely_wired: falselyWired,
    file: file.slice(root.length + 1),
  };
}).sort((a, b) => a.slug.localeCompare(b.slug));

const catalog = JSON.parse(readFileSync(resolve(root, "library/guides/design-assets/catalog.json"), "utf8"));
const resources = Array.isArray(catalog.resources) ? catalog.resources : [];
const coverage = {
  total: resources.length,
  stage_guidance: resources.filter(item => item.stage_guidance).length,
  retrieval: resources.filter(item => item.retrieval).length,
  review_gated: resources.filter(item => Array.isArray(item.retrieval?.stages) && item.retrieval.stages.includes("review")).length,
  relationship_visual: resources.filter(item => {
    const intent = item.retrieval?.intent ?? [];
    return intent.some(term => /比例对照|局部聚焦|连线归因|形态演化|分屏对比|图表生长/.test(term));
  }).length,
};

const falselyWired = capabilities.filter(item => item.falsely_wired);
const report = {
  ok: falselyWired.length === 0,
  capabilities: {
    total: capabilities.length,
    wired: capabilities.filter(item => item.status === "wired").length,
    registered_manual: capabilities.filter(item => item.status !== "wired").length,
    maturity: {
      chained: capabilities.filter(item => item.maturity === "chained").length,
      "tool-only": capabilities.filter(item => item.maturity === "tool-only").length,
      "skill-doc": capabilities.filter(item => item.maturity === "skill-doc").length,
    },
    items: capabilities,
  },
  catalog: coverage,
  failures: falselyWired.map(item => `${item.slug} 标记 wired 但缺少声明依赖：${item.missing_dependencies.join("、")}`),
};

console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);
