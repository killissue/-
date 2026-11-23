// 设计系统综合体第 2 期：把现有资料目录投影为 core 的单元，不复制、不改写原文件。
// - guides：server/src/guides.ts 索引 + library/guides/<id>.md，内容哈希取 md 原文；
// - openmotion：library/guides/openmotion/catalog.json，内容哈希取条目（含源码包 SHA-256）；
// - design-assets：library/guides/design-assets/catalog.json。
// 上游资料在本项目尚无交付验收证据，单元状态一律为 candidate。
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { UNIT_SCHEMA, unitManifestSchema, type CatalogSource, type UnitManifest } from "../../shared/design-unit";
import { GUIDES } from "./guides";

export interface CatalogUnit {
  manifest: UnitManifest;
  content_hash: string;
  ref: string;
}

interface CatalogEntry {
  id: string;
  kind: string;
  title: string;
  summary: string;
  keywords?: string[];
  source: string;
  author?: string;
  guide?: string;
  archive?: string;
  poster?: string;
  preview?: string;
  note?: string;
  sha256?: string;
  archiveSha256?: string;
  duration?: number;
  width?: number;
  height?: number;
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+/, "");
const clip = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text);
const tagsOf = (values: (string | undefined)[]) =>
  [...new Set(values.map(value => (value ?? "").trim()).filter(value => value && value.length <= 40))].slice(0, 40);
const localRef = (path: string) => (path.startsWith("/") ? `library${path}` : path);

function pick(entry: CatalogEntry, keys: (keyof CatalogEntry)[]) {
  return Object.fromEntries(keys.flatMap(key => (entry[key] === undefined ? [] : [[key, entry[key]]])));
}

export function catalogUnits(source: CatalogSource, libraryRoot: string): { units: CatalogUnit[]; issues: string[] } {
  const units: CatalogUnit[] = [];
  const issues: string[] = [];
  const add = (raw: Record<string, unknown>, contentHash: string, ref: string) => {
    const parsed = unitManifestSchema.safeParse(raw);
    if (!parsed.success) {
      issues.push(`${source}：${String(raw["id"])}：${parsed.error.issues.map(issue => issue.message).join("；")}`);
      return;
    }
    units.push({ manifest: parsed.data, content_hash: contentHash, ref });
  };
  const readCatalog = (rel: string): { commit?: string; resources: CatalogEntry[] } | undefined => {
    const file = resolve(libraryRoot, rel);
    if (!existsSync(file)) { issues.push(`${source}：缺少 library/${rel}`); return undefined; }
    return JSON.parse(readFileSync(file, "utf8")) as { commit?: string; resources: CatalogEntry[] };
  };

  if (source === "guides") {
    for (const guide of GUIDES) {
      const rel = `guides/${guide.id}.md`;
      const file = resolve(libraryRoot, rel);
      const present = existsSync(file);
      if (!present) issues.push(`guides：${guide.id} 缺少 library/${rel}`);
      const local = guide.id.startsWith("characters/");
      add({
        schema: UNIT_SCHEMA, id: `guides/${slug(guide.id.replaceAll("/", "."))}`, kind: "guide",
        name: clip(guide.title, 120), version: "0.0.0+guides", description: clip(guide.summary, 2000),
        source: local
          ? { origin: "user", url: "", license: "", attribution: "用户提供" }
          : { origin: "GoogleChrome/modern-web-guidance", url: "https://github.com/GoogleChrome/modern-web-guidance", license: "Apache-2.0", attribution: "Google Chrome 团队" },
        tags: tagsOf([guide.category]), status: "candidate",
        body: { catalog: "guides", entry_id: guide.id, category: guide.category },
      }, present ? sha256(readFileSync(file)) : sha256(stable(guide)), `library/${rel}`);
    }
  }

  if (source === "openmotion") {
    const catalog = readCatalog("guides/openmotion/catalog.json");
    const commit = (catalog?.commit ?? "").slice(0, 7).replace(/[^0-9a-f]/g, "") || "unknown";
    for (const entry of catalog?.resources ?? []) {
      const recipe = entry.kind === "recipe";
      add({
        schema: UNIT_SCHEMA, id: `${recipe ? "recipes" : "templates"}/openmotion.${slug(entry.id)}`, kind: recipe ? "recipe" : "template",
        name: clip(entry.title, 120), version: `0.0.0+openmotion.${commit}`, description: clip(entry.summary, 2000),
        source: { origin: "nexu-io/openmotion", url: clip(entry.source, 500), license: "Apache-2.0（见 library/guides/openmotion/LICENSE-openmotion.txt）", attribution: clip(entry.author ?? "OpenMotion", 500) },
        tags: tagsOf(entry.keywords ?? []), status: "candidate",
        body: { catalog: "openmotion", entry_id: entry.id, resource_kind: entry.kind, ...pick(entry, ["guide", "archive", "poster", "preview", "duration", "width", "height", "note"]) },
      }, sha256(stable(entry)), localRef(entry.archive ?? entry.guide ?? entry.source));
    }
  }

  if (source === "design-assets") {
    const catalog = readCatalog("guides/design-assets/catalog.json");
    for (const entry of catalog?.resources ?? []) {
      add({
        schema: UNIT_SCHEMA, id: `templates/assets.${slug(entry.id)}`, kind: "template",
        name: clip(entry.title, 120), version: "0.0.0+local", description: clip(entry.summary, 2000),
        source: { origin: "user", url: "", license: "", attribution: clip(entry.author ?? "用户提供", 500) },
        tags: tagsOf(entry.keywords ?? []), status: "candidate",
        body: { catalog: "design-assets", entry_id: entry.id, resource_kind: entry.kind, ...pick(entry, ["guide", "archive", "poster", "sha256"]) },
      }, sha256(stable(entry)), localRef(entry.archive ?? entry.guide ?? entry.source));
    }
  }
  return { units, issues };
}
