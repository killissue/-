import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { removeTestDirectory } from "./fixtures/remove-test-directory";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { resourceKinds } from "../shared/design-resources.mjs";
import { SYSTEM_SCHEMA, UNIT_SCHEMA } from "../shared/design-unit";

const root = resolve(import.meta.dir, "..");

test("design systems filter projected records by their original catalog kind without changing their IDs", async () => {
  const dir = testDir("resource-kind");
  const library = resolve(dir, "library");
  const core = resolve(library, "design-systems/core");
  const assets = resolve(library, "guides/design-assets");
  const template = "templates/original";
  mkdirSync(resolve(core, "units", template), { recursive: true });
  mkdirSync(assets, { recursive: true });
  writeFileSync(resolve(core, "../registry.json"), JSON.stringify({ schema: "director-design-system-index/v1", systems: [] }));
  writeFileSync(resolve(core, "system.json"), JSON.stringify({
    schema: SYSTEM_SCHEMA, id: "core", name: "核心", origin: "core", version: "1.0.0",
    units: ["units/" + template], catalogs: ["design-assets"], source: {},
  }));
  const identity = { schema: UNIT_SCHEMA, id: template, kind: "template", name: "独立模板", version: "1.0.0", status: "candidate", source: {} };
  writeFileSync(resolve(core, "units", template, "unit.json"), JSON.stringify(identity));
  writeFileSync(resolve(assets, "catalog.json"), JSON.stringify({ resources: Object.entries(resourceKinds).flatMap(([kind, title]) =>
    [1, 2].map(n => ({ id: `${kind}-${n}`, title: `${title}示例 ${n}`, kind, summary: "目录原始类型", keywords: ["分类"], source: "local.md" }))) }));
  const app = await createApplication(root, resolve(dir, "data"), false, { libraryDir: library });
  try {
    const get = async (action: string, args: Record<string, unknown>) => (await app.call(action, args)).data as any;
    const all = await get("listDesignUnits", { system_id: "core" });
    expect(all.total).toBe(1 + 2 * Object.keys(resourceKinds).length);
    for (const kind of Object.keys(resourceKinds)) {
      const result = await get("listDesignUnits", { system_id: "core", resource_kind: kind, query: "分类", limit: 1, offset: 1 });
      expect(result.total).toBe(2);
      expect(result.units.map((unit: any) => [unit.id, unit.resource_kind])).toEqual([[`templates/assets.${kind}-2`, kind]]);
      const { unit } = await get("getDesignUnit", { system_id: "core", id: `templates/assets.${kind}-2` });
      expect(unit.resource_kind).toBe(kind);
    }
    expect((await get("listDesignUnits", { system_id: "core", kind: "template", resource_kind: null })).units.map((unit: any) => unit.id)).toEqual([template]);
    expect((await get("listDesignUnits", { system_id: "core", kind: "template" })).total).toBe(1 + 2 * Object.keys(resourceKinds).length);
  } finally { app.reader.raw.close(); app.raw.close(); await removeTestDirectory(dir); }
});

test("guide recommendations keep the default project scope isolated from searchable web references", async () => {
  const dir = testDir("guide-scope");
  const app = await createApplication(root, dir, false);
  try {
    const recommend = async (args: Record<string, unknown>) => ((await app.call("recommendGuides", args)).data as { recommendations: { id: string }[] }).recommendations;
    const catalog = (await app.call("listGuides", { query: "" })).data as { guides: { id: string; title: string }[] };
    expect(catalog.guides.every(guide => /\p{Script=Han}/u.test(guide.title))).toBe(true);
    const original = (await app.call("listGuides", { query: "CSS: Modern Architecture" })).data as typeof catalog;
    expect(original.guides[0]).toMatchObject({ id: "css/css", title: "现代 CSS 架构" });
    const web = await recommend({ text: "animation css", scope: "web" });
    expect(web.length).toBeGreaterThan(0);
    expect(catalog.guides.some(item => item.id === web[0]?.id)).toBe(true);
    await app.call("setLibraryFavorite", { kind: "guide", id: web[0]!.id, favorite: true });
    expect(await recommend({ text: "animation css" })).toEqual([]);
    expect((await recommend({ text: "动作节奏：小手下拉后回弹" })).some(item => item.id === "scene/action-timing")).toBe(true);
    const local = await recommend({ text: "公共标志小人 SVG animation CSS" });
    expect(local.map(item => item.id)).toEqual(["characters/public-sign-figure"]);
    expect(await recommend({ text: "公共标志小人 SVG animation CSS", exclude_ids: local.map(item => item.id) })).toEqual([]);
    expect((await recommend({ text: "公共标志小人 SVG animation CSS", scope: "web" })).some(item => item.id.startsWith("characters/"))).toBe(false);
  } finally { app.reader.raw.close(); app.raw.close(); await removeTestDirectory(dir); }
});
