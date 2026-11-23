import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";

type App = Awaited<ReturnType<typeof createApplication>>;
type Report = {
  verdict: string; carry_rate: number | null; issues: string[];
  boundaries: { from: string; to: string; carried: boolean }[];
  cadence: { ratio: number | null; ok: boolean }; rests: { ok: boolean; min_frames: number };
};
const root = resolve(import.meta.dir, "..");
let app: App;
let restored: App | undefined;
let projectId = 0;
const blank = { style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] };
const scene = (slug: string, dur: number, extra: Record<string, unknown> = {}) =>
  app.call("upsertScene", { ...blank, project_id: projectId, title: slug, slug, dur_frames: dur, intent: `${slug} 的意图`, ...extra });
const check = async () => (await app.call("checkProjectContinuity", { project_id: projectId })).data as Report;
const pack = async () => JSON.parse(((await app.call("buildTaskPack", { project_id: projectId })).data as { json: string }).json);

beforeAll(async () => {
  app = await createApplication(root, mkdtempSync(resolve(root, "work/continuity-")), false);
  projectId = ((await app.call("createProject", { name: "一镜到底", goal: "发布片", script: "" })).data as { id: number }).id;
});
afterAll(() => {
  restored?.reader.raw.close(); restored?.raw.close();
  app.reader.raw.close(); app.raw.close();
});

test("a slideshow-like plan is flagged: no carry at boundaries, flat cadence, no rests", async () => {
  expect((await check()).verdict).toBe("empty");
  const ids: number[] = [];
  for (const slug of ["prompt", "window", "phone"]) ids.push(((await scene(slug, 60)).data as { id: number }).id);
  const report = await check();
  expect(report.verdict).toBe("warn");
  expect(report.boundaries.map(item => [item.from, item.to, item.carried])).toEqual([["prompt", "window", false], ["window", "phone", false]]);
  expect(report.carry_rate).toBe(0);
  expect(report.cadence).toMatchObject({ ratio: 1, ok: false });
  expect(report.rests).toMatchObject({ ok: false, min_frames: 15 });
  expect(report.issues).toHaveLength(4);
  const before = await pack();
  expect(before.scenes.every((item: Record<string, unknown>) => !("carry" in item))).toBe(true);
  expect(before.index.continuity.verdict).toBe("warn");

  await scene("prompt", 24, { id: ids[0], carry: { in: "", out: "输入框", hold_frames: 0 } });
  await scene("window", 120, { id: ids[1], carry: { in: "输入框展开成窗口", out: "", hold_frames: 18 } });
  await scene("phone", 48, { id: ids[2], carry: { in: "窗口收拢进手机", out: "", hold_frames: 0 } });
  const fixed = await check();
  expect(fixed).toMatchObject({ verdict: "pass", carry_rate: 1, issues: [] });
  expect(fixed.cadence).toMatchObject({ ratio: 5, ok: true });
  const after = await pack();
  expect(after.scenes[1].carry).toEqual({ in: "输入框展开成窗口", out: "", hold_frames: 18 });
  expect(after.scenes[0].carry).toEqual({ in: "", out: "输入框", hold_frames: 0 });
  const listed = (await app.call("listScenes", { project_id: projectId })).data as { scenes: { carry: { in: string } }[] };
  expect(listed.scenes.map(item => item.carry.in)).toEqual(["", "输入框展开成窗口", "窗口收拢进手机"]);
});

test("scene carry survives export and import", async () => {
  const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
  restored = await createApplication(root, mkdtempSync(resolve(root, "work/continuity-restored-")), false);
  await restored.call("importAll", { json: exported.json });
  const read = async (on: App) => ((await on.call("listScenes", { project_id: projectId })).data as { scenes: { carry: unknown }[] }).scenes.map(item => item.carry);
  expect(await read(restored)).toEqual(await read(app));
});
