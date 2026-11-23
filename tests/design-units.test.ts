import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { GUIDES } from "../server/src/guides";

type Summary = { id: string; kind: string; system_id: string; origin: string; status: string; content_hash: string; ref: string };
type Listed = { total: number; issues: string[]; units: Summary[] };
const root = resolve(import.meta.dir, "..");
let app: Awaited<ReturnType<typeof createApplication>>;
beforeAll(async () => { app = await createApplication(root, mkdtempSync(resolve(root, "work/design-units-"))); });
afterAll(() => app.raw.close());
const list = async (args: Record<string, unknown>) => (await app.call("listDesignUnits", args)).data as Listed;

test("guides are listed as core units with the markdown file as their content hash", async () => {
  const guides = await list({ kind: "guide", limit: 200, refresh: true });
  expect(guides.issues).toEqual([]);
  expect(guides.total).toBe(GUIDES.length);
  expect((await list({ query: "fluid scaling" })).units.map(unit => unit.id)).toContain("guides/css.fluid-scaling");
  const { unit } = (await app.call("getDesignUnit", { id: "guides/css.fluid-scaling" })).data as { unit: Summary & { source: { license: string } } };
  expect(unit).toMatchObject({ kind: "guide", system_id: "core", origin: "catalog", status: "candidate", ref: "library/guides/css/fluid-scaling.md" });
  expect(unit.source.license).toBe("Apache-2.0");
  expect(unit.content_hash).toBe(createHash("sha256").update(readFileSync(resolve(root, unit.ref))).digest("hex"));
});

test("capabilities appear as core tool units with wired mapped to verified", async () => {
  const rows = app.raw.query("SELECT slug, status FROM capabilities").all() as { slug: string; status: string }[];
  expect(rows.length).toBeGreaterThan(0);
  const tools = (await list({ kind: "tool", limit: 200 })).units.filter(unit => unit.origin === "capability");
  expect(tools).toHaveLength(rows.length);
  for (const row of rows) {
    const unit = tools.find(item => item.ref === `db:capabilities/${row.slug}`)!;
    expect(unit.status).toBe(row.status === "wired" ? "verified" : "candidate");
  }
});

test("units can be filtered by system and kind, and unknown ids are rejected", async () => {
  expect((await list({ system_id: "stripe" })).total).toBe(0);
  await expect(app.call("listDesignUnits", { system_id: "no-such-system" })).rejects.toThrow("不存在");
  await expect(app.call("getDesignUnit", { id: "guides/no-such-guide" })).rejects.toThrow("不存在");
  const recipes = await list({ kind: "recipe", system_id: "core", limit: 200 });
  expect(recipes.total).toBeGreaterThan(0);
  for (const unit of recipes.units) expect(unit.id.startsWith("recipes/openmotion.")).toBe(true);
  const manifest = (await app.call("getDesignUnit", { id: "algorithms/music-beats" })).data as { unit: Summary & { body: { runtime?: { entry?: string } } } };
  expect(manifest.unit).toMatchObject({ origin: "manifest", system_id: "core", kind: "algorithm" });
  expect(manifest.unit.body.runtime?.entry).toBe("integrations/librosa/analyze.py");
});
