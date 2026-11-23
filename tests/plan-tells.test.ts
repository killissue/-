import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { detectPlanTells } from "../server/src/actions/lib/continuity";

type App = Awaited<ReturnType<typeof createApplication>>;
const root = resolve(import.meta.dir, "..");
let app: App;

const layer = (id: string, type: string, preset: string, dur = 12, content = id) => ({ id, type, content, at: { x: 0.5, y: 0.5 }, in: { preset, at: 0, dur }, out: null });
const scene = (slug: string, extra: Record<string, unknown> = {}, layers: unknown[] = []) => ({
  slug, title: slug, durFrames: 60, carryJson: "{}", layersJson: JSON.stringify(layers),
  intent: "", style: "", camera: "", motion: "", material: "", ...extra,
});
const ids = (tells: { unit_id: string }[]) => tells.map(item => item.unit_id.replace("standards/review.", ""));

beforeAll(async () => { app = await createApplication(root, mkdtempSync(resolve(root, "work/plan-tells-")), false); });
afterAll(() => { app.reader.raw.close(); app.raw.close(); });

test("a templated plan shows every computable AI tell, with evidence and the scenes involved", () => {
  const tells = detectPlanTells([
    scene("hook", { camera: "缓慢推近", style: "紫色渐变背景" }, [layer("title", "text", "fade"), layer("bg", "shape", "fade")]),
    scene("feature", { camera: "慢推到界面", style: "粒子漂浮" }, [layer("caption", "text", "fade"), layer("ui", "image", "fade")]),
    scene("end", { camera: "推近 logo", intent: "logo 定格加口号" }, [layer("slogan", "text", "fade")]),
  ]);
  expect(ids(tells)).toEqual(["tell-fade-all", "tell-text-pop", "tell-slow-push", "tell-end-card", "tell-glow-fill"]);
  expect(tells[0]!.evidence).toContain("5 个入场里有 5 个");
  expect(tells[2]!.scenes).toEqual(["hook", "feature", "end"]);
  expect(tells[4]!.scenes).toEqual(["hook", "feature"]);
});

test("varied entrances, negated words and a single glow are not flagged, but a restrained film type is stricter", () => {
  const varied = [
    scene("hook", { camera: "静止", style: "不用光晕，平涂" }, [layer("title", "text", "rise", 8), layer("bg", "shape", "cut")]),
    scene("feature", { camera: "横移", style: "粒子在背景" }, [layer("caption", "text", "typewriter", 30), layer("ui", "image", "grow", 20)]),
    scene("end", { camera: "静止", intent: "引导下载" }, [layer("cta", "text", "pop", 6), layer("shot", "image", "fade", 12)]),
  ];
  expect(detectPlanTells(varied)).toEqual([]);
  expect(ids(detectPlanTells(varied, "brand"))).toEqual(["tell-glow-fill"]);
  expect(detectPlanTells(varied, "brand")[0]!.evidence).toContain("品牌片的特效分寸是克制");
});

test("tells reach the continuity check and the task pack index", async () => {
  const projectId = ((await app.call("createProject", { name: "模板感", goal: "发布片", script: "" })).data as { id: number }).id;
  const blank = { style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", marks: [], cues: [] };
  for (const slug of ["a", "b"]) {
    await app.call("upsertScene", { ...blank, project_id: projectId, title: slug, slug, dur_frames: 60, intent: `${slug} 意图`,
      layers: [layer(`${slug}1`, "text", "fade"), layer(`${slug}2`, "text", "fade")] });
  }
  const report = (await app.call("checkProjectContinuity", { project_id: projectId })).data as { verdict: string; tells: { unit_id: string }[] };
  expect(report.verdict).toBe("warn");
  expect(ids(report.tells)).toEqual(["tell-fade-all", "tell-text-pop"]);
  const pack = JSON.parse(((await app.call("buildTaskPack", { project_id: projectId })).data as { json: string }).json);
  expect(ids(pack.index.continuity.tells)).toEqual(["tell-fade-all", "tell-text-pop"]);
});
