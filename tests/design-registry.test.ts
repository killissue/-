import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { extendsChain, loadDesignRegistry, loadVendoredIndex } from "../server/src/design-registry";
import { findDesignSystem } from "../server/src/design-systems";
import { GUIDES } from "../server/src/guides";
import { unitManifestSchema, vendoredIndexSchema } from "../shared/design-unit";

const root = resolve(import.meta.dir, "..");

const freshIndex = vendoredIndexSchema.parse(JSON.parse(readFileSync(resolve(root, "library/design-systems/registry.json"), "utf8")));

test("the built-in design index ships Radix Colors and Open Props", () => {
  expect(freshIndex.systems.map(system => [system.id, system.badge])).toEqual([["radix-colors", "base"], ["open-props", "base"]]);
  expect(loadVendoredIndex().filter(system => system.badge === "base")).toEqual(freshIndex.systems);
  expect(findDesignSystem("material-3")).toBeUndefined();
  expect(findDesignSystem("stripe")).toBeUndefined();
  expect(findDesignSystem("core")).toBeUndefined();
});

test("a separate official index adds the three systems under their existing IDs", () => {
  const dir = testDir("official-index");
  writeFileSync(resolve(dir, "registry.json"), JSON.stringify(freshIndex));
  expect(loadVendoredIndex(dir)).toEqual(freshIndex.systems);

  const ids = ["carbon", "primer", "antd-official"];
  const legacy = JSON.parse(readFileSync(resolve(import.meta.dir, "fixtures/design-systems-legacy.json"), "utf8")) as typeof freshIndex.systems;
  const official = legacy.filter(system => ids.includes(system.id));
  expect(official.map(system => system.id)).toEqual(ids);
  writeFileSync(resolve(dir, "registry.official.json"), JSON.stringify({ schema: freshIndex.schema, systems: official }));
  expect(loadVendoredIndex(dir)).toEqual([...official, ...freshIndex.systems]);
});

test("the bundled library scans cleanly, core holds the sample unit and every upstream system inherits core", () => {
  const registry = loadDesignRegistry();
  expect(registry.issues).toEqual([]);
  const catalog = (path: string) => (JSON.parse(readFileSync(resolve(root, path), "utf8")) as { resources: unknown[] }).resources.length;
  const core = registry.systems.find(system => system.id === "core")!;
  expect(core).toMatchObject({ origin: "core", extends: [] });
  expect(core.unit_ids).toHaveLength(1 + 20 + 1 + 8 + 2 + GUIDES.length + catalog("library/guides/design-assets/catalog.json"));
  expect(core.unit_ids).toContain("recipes/animation-stack-baseline");
  expect(core.unit_ids).toContain("algorithms/cel-surface");
  expect(core.unit_ids).toContain("recipes/mechanism-metaphor");
  expect(core.unit_ids.filter(id=>id.startsWith("styles/")).sort()).toEqual(["glass-studio","ink-wash","paper-collage","paper-layers","particle-type","pixel-quest","shadow-puppet","wind-title"].map(id=>"styles/"+id));
  for (const id of ["algorithms/music-beats", "guides/css.fluid-scaling", "templates/assets.public-sign-figure"]) {
    expect(core.unit_ids).toContain(id);
  }
  expect(registry.units.find(unit => unit.manifest.id === "algorithms/music-beats")).toMatchObject({ origin: "manifest", ref: "library/design-systems/core/units/algorithms/music-beats/unit.json" });
  for (const system of registry.systems.filter(item => item.origin === "vendored")) expect(system.extends).toEqual(["core"]);
  expect(extendsChain(registry, "radix-colors")).toEqual(["core", "radix-colors"]);
  for (const unit of registry.units) expect(unit.content_hash).toMatch(/^[0-9a-f]{64}$/);
});

test("unit manifests reject mismatched ids, self relations and escaping paths", () => {
  const base = { schema: "director-unit/v1", id: "algorithms/demo", kind: "algorithm", name: "示例", version: "1.0.0", source: {} };
  expect(unitManifestSchema.parse(base).relations).toEqual({ uses: [], conflicts: [], supersedes: [], compatible: [], implements: [] });
  expect(() => unitManifestSchema.parse({ ...base, kind: "tool" })).toThrow("tools/");
  expect(() => unitManifestSchema.parse({ ...base, relations: { supersedes: ["algorithms/demo"] } })).toThrow("关联自己");
  expect(() => unitManifestSchema.parse({ ...base, io: { input: "../secret.json" } })).toThrow("相对路径");
  expect(() => unitManifestSchema.parse({ ...base, version: "1.0" })).toThrow("x.y.z");
});

test("invalid manifests, missing parents and inheritance cycles are reported instead of loaded", () => {
  const dir = testDir("design-registry");
  const put = (path: string, value: unknown) => {
    mkdirSync(dirname(resolve(dir, path)), { recursive: true });
    writeFileSync(resolve(dir, path), JSON.stringify(value));
  };
  const system = (id: string, extra: Record<string, unknown> = {}) => ({ schema: "director-design-system/v1", id, name: id, origin: "user", version: "0.1.0", source: {}, ...extra });
  put("registry.json", { schema: "director-design-system-index/v1", systems: [] });
  put("core/system.json", system("core", { origin: "core", units: ["units/good", "units/bad", "units/missing"] }));
  put("core/units/good/unit.json", { schema: "director-unit/v1", id: "skills/good", kind: "skill", name: "好", version: "1.0.0", source: {} });
  put("core/units/bad/unit.json", { schema: "director-unit/v1", id: "tools/bad", kind: "skill", name: "坏", version: "1.0.0", source: {} });
  put("mine/system.json", system("other"));
  put("orphan/system.json", system("orphan", { extends: ["nope"] }));
  put("loop-a/system.json", system("loop-a", { extends: ["loop-b"] }));
  put("loop-b/system.json", system("loop-b", { extends: ["loop-a"] }));
  put("upstream/system.json", system("upstream", { origin: "vendored" }));
  const registry = loadDesignRegistry(dir);
  expect(registry.units.map(unit => unit.manifest.id)).toEqual(["skills/good"]);
  const issues = registry.issues.join("\n");
  for (const expected of ["core/units/bad/unit.json", "core/units/missing：缺少 unit.json", "mine/system.json：id「other」", "「nope」", "loop-a → loop-b → loop-a", "upstream/system.json"]) {
    expect(issues).toContain(expected);
  }
  expect(() => extendsChain(registry, "loop-a")).toThrow("循环");
  expect(extendsChain(registry, "core")).toEqual(["core"]);
});
