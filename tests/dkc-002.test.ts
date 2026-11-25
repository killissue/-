import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createApplication } from "../runtime/application";
import type { UnitDetail } from "../server/src/actions/lib/design-unit-lookup";
import { unitManifestSchema } from "../shared/design-unit";

const root = resolve(import.meta.dir, "..");
const fixtures = resolve(import.meta.dir, "fixtures/dkc-002");
const readFixture = (name: string) => JSON.parse(readFileSync(resolve(fixtures, name), "utf8")) as unknown;
const atom = unitManifestSchema.parse(readFixture("atom.json"));
const combo = unitManifestSchema.parse(readFixture("combo.json"));
const duration = atom.parameters![0]!;
const reference = atom.evidence![0]!;

test("DKC-002 reads all existing unit manifests without a migration", () => {
  const library = resolve(root, "library");
  const paths = readdirSync(library, { recursive: true, encoding: "utf8" }).filter(path => /(?:^|[\\/])unit\.json$/.test(path));
  expect(paths.length).toBeGreaterThan(0);
  const rejected = paths.filter(path => !unitManifestSchema.safeParse(JSON.parse(readFileSync(resolve(library, path), "utf8"))).success);
  expect(rejected).toEqual([]);
});

test.each([
  ["level", { ...atom, level: "feature" }, ["level"]],
  ["missing parameter default", { ...atom, parameters: [{ ...duration, default: undefined }] }, ["parameters", 0, "default"]],
  ["missing numeric range", { ...atom, parameters: [{ ...duration, range: undefined }] }, ["parameters", 0, "range"]],
  ["default outside range", { ...atom, parameters: [{ ...duration, default: 2 }] }, ["parameters", 0, "default"]],
  ["default type", { ...atom, parameters: [{ ...duration, default: "0.2" }] }, ["parameters", 0, "default"]],
  ["missing reference locator", { ...atom, evidence: [{ ...reference, locator: undefined }] }, ["evidence", 0, "locator"]],
  ["escaping evidence path", { ...atom, evidence: [{ ...reference, ref: "../curve.txt" }] }, ["evidence", 0, "ref"]],
  ["self compatible", { ...atom, relations: { compatible: [atom.id] } }, ["relations", "compatible"]],
  ["self implements", { ...atom, relations: { implements: [atom.id] } }, ["relations", "implements"]],
  ["versioned self use", { ...atom, relations: { uses: [`${atom.id}@1.0.0`] } }, ["relations", "uses"]],
] as const)("DKC-002 rejects %s at the relevant field", (_name, manifest, path) => {
  const validation = unitManifestSchema.safeParse(manifest);
  expect(validation.success).toBe(false);
  expect(validation.error?.issues).toContainEqual(expect.objectContaining({ path: [...path], message: expect.any(String) }));
});

test("DKC-002 permits partial fields on other levels and validates references by kind", () => {
  expect(unitManifestSchema.parse({
    ...atom,
    level: "system",
    parameters: [{ name: "settle_duration", type: "number" }],
    evidence: [
      { kind: "url", role: "reference", ref: "https://example.org/curve", locator: "第 1 节" },
      { kind: "run-batch", role: "review", ref: { run_id: 1, batch_id: "batch-1" } },
    ],
  }).parameters).toEqual([{ name: "settle_duration", type: "number" }]);
  expect(unitManifestSchema.safeParse({
    ...atom,
    evidence: [{ kind: "run-batch", role: "review", ref: "batch-1" }],
  }).success).toBe(false);
});

test("DKC-002 queries versioned samples and tracks local evidence without changing stack and pack shapes", async () => {
  const directory = mkdtempSync(resolve(root, "work/dkc-units-"));
  const library = resolve(directory, "library");
  const put = (file: string, value: unknown) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value), "utf8");
  };
  const core = resolve(library, "design-systems/core");
  const atomDir = resolve(core, "units/cubic-settle");
  const atomPath = resolve(atomDir, "unit.json");
  const comboPath = resolve(core, "units/review-focus/unit.json");
  put(resolve(library, "design-systems/registry.json"), { schema: "director-design-system-index/v1", systems: [] });
  put(resolve(core, "system.json"), {
    schema: "director-design-system/v1", id: "core", name: "核心", origin: "core", version: "1.0.0",
    source: {}, units: ["units/cubic-settle", "units/review-focus"],
  });
  put(atomPath, readFixture("atom.json"));
  put(comboPath, readFixture("combo.json"));
  const sourceFile = resolve(atomDir, "curve.txt");
  copyFileSync(resolve(fixtures, "curve.txt"), sourceFile);

  const app = await createApplication(root, resolve(directory, "data"), false, { libraryDir: library });
  const get = async (id: string) => (await app.call("getDesignUnit", { id })).data as { unit: UnitDetail };
  const list = async () => (await app.call("listDesignUnits", { system_id: "core", refresh: true })).data as
    { issues: string[]; units: Pick<UnitDetail, "id" | "level" | "protocol_warnings" | "content_hash">[] };
  try {
    const first = await list();
    expect(first.issues).toEqual([]);
    expect(first.units).toContainEqual(expect.objectContaining({ id: combo.id, level: "combo", protocol_warnings: [] }));
    const atomResult = (await get(atom.id)).unit;
    expect(atomResult).toMatchObject({
      level: "atom", evidence: atom.evidence, constraint: "preferred", effective_constraint: "preferred", unrecorded: null,
      parameters: [{ ...duration, source: "manifest", effective_constraint: "preferred", unrecorded: null }],
    });
    expect((await get(combo.id)).unit).toMatchObject({
      level: "combo", semantic: combo.semantic, relations: combo.relations, parameters: [], protocol_warnings: [], unrecorded: null,
    });
    expect((await list()).units.find(unit => unit.id === atom.id)?.content_hash).toBe(atomResult.content_hash);
    writeFileSync(sourceFile, "p(t) = 1 - (1 - clamp(t / d, 0, 1))^3\n");
    expect((await list()).units.find(unit => unit.id === atom.id)?.content_hash).not.toBe(atomResult.content_hash);

    const { id: projectId } = (await app.call("createProject", { name: "协议样例", goal: "减速落位", script: "" })).data as { id: number };
    await app.call("setProjectDesignStack", { project_id: projectId, expected_version: 0, stack: { entries: [] } });
    const stack = (await app.call("getProjectDesignStack", { project_id: projectId })).data as { selected_units: { id: string }[] };
    const result = (await app.call("buildTaskPack", { project_id: projectId })).data as { json: string };
    const pack = JSON.parse(result.json) as { designStack: { selected_units: { id: string }[] } };
    expect(stack.selected_units.map(unit => unit.id)).toEqual([atom.id, combo.id]);
    expect(pack.designStack.selected_units).toEqual(stack.selected_units);
    expect(Object.keys(pack.designStack.selected_units[0]!).sort()).toEqual(
      ["id", "kind", "system_id", "version", "content_hash", "status", "production_ready", "matched_by"].sort(),
    );

    const updated = (await get(atom.id)).unit;
    await app.call("updateUnit", {
      system_id: "core", expected_hash: updated.content_hash, reason: "更新落位时长样例",
      unit: { ...atom, version: "1.1.0" },
    });
    expect((await get(combo.id)).unit.protocol_warnings).toEqual([]);
    put(comboPath, { ...combo, relations: { uses: [`${atom.id}@2.0.0`] } });
    const missing = await list();
    expect(missing.issues).toEqual([]);
    expect(missing.units.find(unit => unit.id === combo.id)?.protocol_warnings[0]).toContain(`${atom.id}@2.0.0`);
    put(comboPath, { ...combo, relations: {} });
    await list();
    expect((await get(combo.id)).unit.protocol_warnings[0]).toContain("尚未引用");
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});

test("DKC-002 reports actual missing fields and projects old style knobs without invented defaults", async () => {
  const app = await createApplication(root, mkdtempSync(resolve(root, "work/dkc-legacy-")), false);
  const get = async (id: string) => ((await app.call("getDesignUnit", { id })).data as { unit: UnitDetail }).unit;
  try {
    const guide = await get("guides/css.fluid-scaling");
    expect(guide).toMatchObject({
      level: null, semantic: null, parameters: null, evidence: null, constraint: null, effective_constraint: "optional",
      preferred_for: null, unrecorded: { status: "未补录", fields: ["level", "semantic", "parameters", "evidence", "constraint", "preferred_for"] },
    });
    const style = await get("styles/paper-layers");
    expect(style.unrecorded?.fields).toContain("parameters");
    const palette = style.parameters?.find(parameter => parameter.name === "palette");
    expect(palette).toMatchObject({
      type: "enum", options: ["暖色", "冷色", "品牌色"], source: "style_knob", style_group: "adjustable",
      unrecorded: { status: "未补录", fields: expect.arrayContaining(["default", "increase_effect", "decrease_effect"]) },
    });
    expect(palette?.default).toBeUndefined();
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});
