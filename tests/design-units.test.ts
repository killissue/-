import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { GUIDES } from "../server/src/guides";

type Summary = { id: string; kind: string; system_id: string; origin: string; status: string; content_hash: string; ref: string };
type Listed = { total: number; issues: string[]; units: Summary[] };
const root = resolve(import.meta.dir, "..");
let app: Awaited<ReturnType<typeof createApplication>>;
beforeAll(async () => { app = await createApplication(root, testDir("design-units")); });
afterAll(() => app.raw.close());
const list = async (args: Record<string, unknown>) => (await app.call("listDesignUnits", args)).data as Listed;

test("guides are listed as core units with the markdown file as their content hash", async () => {
  const guides = await list({ kind: "guide", system_id: "core", limit: 200, refresh: true });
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
  const skills = await list({ system_id: "video-vfx", kind: "skill" });
  expect(skills.units).toContainEqual(expect.objectContaining({ id: "skills/video-vfx-builder", system_id: "video-vfx", kind: "skill" }));
  await expect(app.call("listDesignUnits", { system_id: "material-3" })).rejects.toThrow("不存在");
  await expect(app.call("listDesignUnits", { system_id: "no-such-system" })).rejects.toThrow("不存在");
  await expect(app.call("getDesignUnit", { id: "guides/no-such-guide" })).rejects.toThrow("不存在");
  const algorithms = await list({ kind: "algorithm", system_id: "core", limit: 200 });
  expect(algorithms.units.map(unit => unit.id)).toContain("algorithms/music-beats");
  for (const unit of algorithms.units) expect(unit).toMatchObject({ kind: "algorithm", system_id: "core" });
  const recipes = await list({ kind: "recipe", system_id: "core", limit: 200 });
  expect(recipes.units.filter(unit => unit.origin === "catalog" && unit.id.startsWith("recipes/openmotion."))).toEqual([]);
  const manifest = (await app.call("getDesignUnit", { id: "algorithms/music-beats" })).data as { unit: Summary & { body: { runtime?: { entry?: string } } } };
  expect(manifest.unit).toMatchObject({ origin: "manifest", system_id: "core", kind: "algorithm" });
  expect(manifest.unit.body.runtime?.entry).toBe("integrations/librosa/analyze.py");
});

test("skeletal motion exposes the solver, pose bridge and performance skill",async()=>{
  const result=await list({system_id:"skeletal-motion",refresh:true});
  expect(result.issues).toEqual([]);
  expect(result.units.map(u=>u.id)).toEqual(expect.arrayContaining([
    "algorithms/limb-ik","algorithms/contact-carry","algorithms/actor-motion","algorithms/action-library","algorithms/facial-expression","algorithms/line-expression","skills/character-performance"
  ]));
  expect(new Set(result.units.map(u=>u.id)).size).toBe(result.units.length);
  const {unit}= (await app.call("getDesignUnit",{system_id:"skeletal-motion",id:"algorithms/action-library"})).data as {unit:Summary & {version:string;body:{runtime:{entry:string}}}};
  expect(unit).toMatchObject({system_id:"skeletal-motion",kind:"algorithm",status:"candidate"});
  expect(unit.body.runtime.entry).toBe("shared/skeletal-motion/action-library.mjs");
  expect(unit.version).toBe("1.1.0");
});

test("live capability projections report collisions without poisoning the filesystem registry",async()=>{
  const entry={name:"来源样本",description:"",version:"1",repo_url:"",license:"",attribution:"",
    kind:"cli",interfaces:[],inputs:"",outputs:"",checks:[],triggers:[],status:"registered-manual",notes:""};
  const save=async(slug:string,id?:number)=>((await app.call("upsertCapability",{...entry,slug,id})).data as {id:number}).id;
  const query={query:"来源样本",system_id:"core"};
  const first=await save("reg-source");
  const second=await save("REG-SOURCE");
  try{
    const result=await list(query);
    expect(result.total).toBe(2);
    expect(result.issues.join(" ")).toContain("db:capabilities/REG-SOURCE");
    const key={system_id:"core",id:"tools/capability.reg-source"};
    await expect(app.call("getDesignUnit",key)).rejects.toThrow("来源冲突");
    await save("reg-other",second);
    expect((await list(query)).issues).toEqual([]);
    expect((await app.call("getDesignUnit",key)).data).toMatchObject({unit:{ref:"db:capabilities/reg-source"}});
  }finally{
    for(const id of [first,second])await app.call("deleteCapability",{id});
  }
  expect((await list(query)).total).toBe(0);
});
