import { testDir } from "../scripts/lib/test-work.mjs";
import { beforeAll, afterAll, test, expect } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { isSameOrigin } from "../runtime/security";
import * as schema from "../server/src/schema";

const root = resolve(import.meta.dir, "..");
const fixture = testDir("director-tests");
let app: Awaited<ReturnType<typeof createApplication>>;
const historicalBackup = () => readFileSync(resolve(root, "tests/fixtures/synthetic-legacy-export.json"), "utf8");
beforeAll(async () => {
  app = await createApplication(root, fixture, false);
  await app.call("importAll", { json: historicalBackup() });
});
afterAll(() => { app.reader.raw.close(); app.raw.close(); });

test("fresh startup seeds presets without importing the historical handover backup", async () => {
  const directory = testDir("explicit-handover");
  const fresh = await createApplication(root, directory);
  try {
    expect(fresh.raw.query("SELECT count(*) AS n FROM runs").get()).toEqual({ n: 0 });
    expect(fresh.raw.query("SELECT count(*) AS n FROM projects").get()).toEqual({ n: 0 });
    expect(JSON.parse(readFileSync(resolve(directory, "initialized.json"), "utf8")).imported_from).toBe("presets");
  } finally {
    fresh.reader.raw.close(); fresh.raw.close();
  }
});

test("restores relational data and all migrations", async () => {
  const migrations = readdirSync(resolve(root, "drizzle")).filter(name => /^\d+.*\.sql$/.test(name)).length;
  expect((app.raw.query("SELECT count(*) AS n FROM __local_migrations").get() as {n: number}).n).toBe(migrations);
  for (const [table, count] of [["projects", 2], ["runs", 2], ["annotations", 4], ["lessons", 3], ["recipes3d", 1]] as const) {
    expect((app.raw.query(`SELECT count(*) AS n FROM ${table}`).get() as {n: number}).n).toBe(count);
  }
  const retired = new Set(["material-color-utilities", "open-design", "open-design-design-systems"]);
  const historicalCapabilities: { slug: string }[] = JSON.parse(historicalBackup()).capabilities;
  const expectedSlugs = historicalCapabilities.map(capability => capability.slug).filter(slug => !retired.has(slug)).sort();
  const actualSlugs = (app.raw.query("SELECT slug FROM capabilities").all() as { slug: string }[]).map(capability => capability.slug).sort();
  expect(actualSlugs).toEqual(expectedSlugs);
  const running = app.raw.query("SELECT status, batches_json FROM runs WHERE id=2").get() as {status: string; batches_json: string};
  expect(running.status).toBe("running");
  expect(JSON.parse(running.batches_json)).toHaveLength(3);
});

test("keeps historical project and run creation dates", () => {
  const backup = JSON.parse(historicalBackup());
  for (const table of ["projects", "runs", "annotations", "recipes3d"] as const) {
    for (const original of backup[table]) {
      const saved = app.raw.query(`SELECT created_at FROM ${table} WHERE id=?`).get(original.id) as {created_at: number};
      expect(saved.created_at).toBe(new Date(original.created_at).getTime());
    }
  }
});

test("can create a consistent SQLite backup while running", () => {
  const result = app.backup();
  expect(readFileSync(result.path).subarray(0, 15).toString()).toBe("SQLite format 3");
});

test("batch writes roll back together on a constraint failure", async () => {
  await expect(app.db.batch([
    app.db.insert(schema.settings).values({ key: "rollback-probe", value: "first" }),
    app.db.insert(schema.settings).values({ key: "rollback-probe", value: "duplicate" }),
  ])).rejects.toThrow();
  expect(app.raw.query("SELECT * FROM settings WHERE key='rollback-probe'").get()).toBeNull();
});

test("invalid action parameters leave state intact and write a rejection log", async () => {
  await expect(app.call("claimRun", { id: 1 })).rejects.toThrow("claimed_by");
  expect((app.raw.query("SELECT status FROM runs WHERE id=1").get() as {status:string}).status).toBe("pending");
  expect((app.raw.query("SELECT result FROM op_logs ORDER BY id DESC LIMIT 1").get() as {result:string}).result).toBe("rejected");
});

test("request changes invalidate previous handling and prevent stale completion", async () => {
  await app.call("updateAnnotationRequirement", { id: 2, text: "本地验证的新要求" });
  const annotation = app.raw.query("SELECT req_version, handled_req_version, status FROM annotations WHERE id=2").get() as {req_version:number;handled_req_version:number;status:string};
  expect(annotation).toEqual({ req_version: 2, handled_req_version: 1, status: "open" });
  app.raw.query("UPDATE annotations SET status='addressed' WHERE id=2").run();
  const row = app.raw.query("SELECT task_pack_json FROM runs WHERE id=2").get() as {task_pack_json:string};
  const pack = JSON.parse(row.task_pack_json);
  await expect(app.call("completeRun", { id: 2, summary: "拒绝过期处理的测试", outputs: [{ label: "fixture", ref: "fixture.png" }], check_results: pack.checks.map((check:string) => ({ check, result: "pass", note: "fixture" })) })).rejects.toThrow("处理已过期");
  expect((app.raw.query("SELECT status FROM runs WHERE id=2").get() as {status:string}).status).toBe("running");
});

test("origin checks reject lookalike domains and opaque origins", () => {
  expect(isSameOrigin("http://127.0.0.1:18735/path", "http://127.0.0.1:18735")).toBe(true);
  expect(isSameOrigin("http://127.0.0.1.attacker.example:18735", "http://127.0.0.1:18735")).toBe(false);
  expect(isSameOrigin("null", "null")).toBe(false);
  expect(isSameOrigin("data:text/plain,test", "data:text/plain,test")).toBe(false);
});
