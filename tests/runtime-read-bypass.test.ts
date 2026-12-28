import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication, READ_ONLY_ACTIONS } from "../runtime/application";
import { openReadConnection } from "../runtime/database";
import { Actions } from "../server/src/actions";

const root = resolve(import.meta.dir, "..");
const settle = <T,>(promise: Promise<T>, ms = 1500) =>
  Promise.race([promise.then(() => "settled" as const, () => "settled" as const), new Promise<"pending">(done => setTimeout(() => done("pending"), ms))]);

test("every read-only action name is a real action", () => {
  expect([...READ_ONLY_ACTIONS].filter(name => !Object.hasOwn(Actions, name))).toEqual([]);
  expect([...READ_ONLY_ACTIONS].sort()).toEqual(Object.entries(Actions).filter(([, action]) => action.readOnly).map(([name]) => name).sort());
});

test("read-only actions are answered while a write is still waiting in the queue", async () => {
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  const app = await createApplication(root, testDir("read-bypass"), false, { writeGate: () => gate });
  try {
    const write = app.call("createProject", { name: "排队中的项目", goal: "", script: "初稿" });
    expect(await settle(write, 300)).toBe("pending");
    const listed = await app.call("listProjects", {});
    expect((listed.data as { projects: unknown[] }).projects).toHaveLength(0);
    expect(await settle(app.call("listLessons", {}))).toBe("settled");

    // 参数不合法的只读调用仍走队列（保留参数拒绝日志），所以要等队列放行
    const invalid = app.call("listRuns", "not an object");
    expect(await settle(invalid, 300)).toBe("pending");

    release();
    const { id } = (await write).data as { id: number };
    await expect(invalid).rejects.toThrow("参数校验拒绝");
    const after = (await app.call("listProjects", {})).data as { projects: { id: number; name: string }[] };
    expect(after.projects.map(project => project.id)).toEqual([id]);
    expect((await app.call("getProject", { id })).data).toMatchObject({ project: { name: "排队中的项目" } });
  } finally {
    release();
    app.reader.raw.close();
    app.raw.close();
  }
});

test("the read connection refuses writes so a misclassified action cannot bypass the queue", async () => {
  const app = await createApplication(root, testDir("read-only-conn"), false);
  const reader = openReadConnection(app.databasePath);
  try {
    expect(() => reader.raw.exec("INSERT INTO settings (key, value) VALUES ('probe', '1')")).toThrow(/readonly|query_only/i);
    expect((reader.raw.query("SELECT count(*) AS n FROM settings WHERE key = 'probe'").get() as { n: number }).n).toBe(0);
  } finally {
    reader.raw.close();
    app.reader.raw.close();
    app.raw.close();
  }
});
