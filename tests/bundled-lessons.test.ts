import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { removeTestDirectory } from "./fixtures/remove-test-directory";
import { resolve } from "node:path";
import { installBundledLessons } from "../runtime/bundled-lessons";
import { createApplication } from "../runtime/application";

const root = resolve(import.meta.dir, "..");
type App = Awaited<ReturnType<typeof createApplication>>;
type Lesson = { id: number; rule: string; status: string; source_project: string; check_text: string };
const close = (app: App) => { app.reader.raw.close(); app.raw.close(); };
async function list(app: App) {
  return ((await app.call("listLessons", {})).data as { lessons: Lesson[] }).lessons;
}

test("bundled experience appends to an existing workbench, is searchable, and does not revert user edits or resurrect deletions", async () => {
  const data = mkdtempSync(resolve(root, "work/lesson-pack-"));
  const marker = resolve(data, "lesson-pack-paper-archive-20261201.json");
  const colorMarker = resolve(data, "lesson-pack-color-separation-20261201.json");
  const draftMarker = resolve(data, "lesson-pack-draft-rewrite-tide-engine.json");
  const ballMarker = resolve(data, "lesson-pack-ball-contact-visual-20261207.json");
  const tensionMarker = resolve(data, "lesson-pack-visual-tension-20261207.json");
  const richnessMarker = resolve(data, "lesson-pack-visual-richness-20261208.json");
  let app = await createApplication(root, data, false);
  try {
    const { id: own } = (await app.call("upsertLesson", { rule: "旧条目", why: "本机记录", check_text: "不被覆盖", status: "candidate" })).data as { id: number };
    const { id: project_id } = (await app.call("createProject", { name: "原项目", goal: "明度、纵深、文案初稿、早期文案改写、落地回弹、空间透视、首眼叙事、整段配音、画面丰富度", script: "" })).data as { id: number };
    expect(await list(app)).toHaveLength(1);
    close(app);
    writeFileSync(resolve(data, "initialized.json"), "{}");
    app = await createApplication(root, data);
    const lessons = await list(app);
    expect(lessons).toHaveLength(10);
    expect(existsSync(richnessMarker)).toBe(true);
    expect(existsSync(tensionMarker)).toBe(true);
    expect(existsSync(ballMarker)).toBe(true);
    expect(existsSync(marker)).toBe(true);
    expect(existsSync(colorMarker)).toBe(true);
    expect(existsSync(draftMarker)).toBe(true);
    expect(lessons.find(x => x.id === own)?.rule).toBe("旧条目");
    const depthHits = (await app.call("searchLessons", { query: "纵深" })).data as { lessons: Lesson[] };
    expect(depthHits.lessons.some(x => x.source_project.endsWith("paper-archive-20261201/readable-depth"))).toBe(true);
    const colorHits = (await app.call("searchLessons", { query: "明度" })).data as { lessons: Lesson[] };
    expect(colorHits.lessons.some(x => x.source_project.includes("color-separation-20261201/"))).toBe(true);
    const draft = lessons.filter(x => x.source_project.includes("draft-rewrite-tide-engine/"));
    expect(draft.map(x => x.status)).toEqual(["candidate", "candidate"]);
    for (const query of ["动作因果", "文案与分镜边界"]) {
      const hits = (await app.call("searchLessons", { query, status: "candidate" })).data as { lessons: Lesson[] };
      expect(hits.lessons.some(x => draft.some(item => item.id === x.id))).toBe(true);
    }
    const ball = lessons.find(x => x.source_project.endsWith("ball-contact-visual-20261207/readable-contact"))!;
    expect(ball.status).toBe("candidate");
    const ballHits = (await app.call("searchLessons", { query: "落地回弹", status: "candidate" })).data as { lessons: Lesson[] };
    expect(ballHits.lessons.some(item => item.id === ball.id)).toBe(true);
    const tension = lessons.find(x => x.source_project.endsWith("visual-tension-20261207/perspective-type-accent"))!;
    expect(tension.status).toBe("candidate");
    const tensionHits = (await app.call("searchLessons", { query: "空间透视", status: "candidate" })).data as { lessons: Lesson[] };
    expect(tensionHits.lessons.some(item => item.id === tension.id)).toBe(true);
    const style = lessons.find(x => x.source_project.endsWith("/readable-depth"))!;
    const color = lessons.find(x => x.source_project.endsWith("/value-first-color"))!;
    expect(style.status).toBe("candidate");
    expect(style.rule).toContain("近侧挡边");
    expect(color.status).toBe("verified");
    const pack = JSON.parse(((await app.call("buildTaskPack", { project_id })).data as { json: string }).json);
    expect(pack.lessons.some((item: { id: number }) => item.id === color.id)).toBe(true);
    expect(pack.lessons.some((item: { id: number }) => item.id === style.id)).toBe(false);

    expect(pack.lessons.some((item: { id: number }) => draft.some(x => x.id === item.id))).toBe(false);

    expect(pack.lessons.some((item: { id: number }) => item.id === ball.id)).toBe(false);

    expect(pack.lessons.some((item: { id: number }) => item.id === tension.id)).toBe(false);

    const newsKeys = [["首眼叙事", "first-look-tells-the-story"], ["整段配音", "one-meaning-one-voice-take"]];
    for (const [query, key] of newsKeys) {
      const entry = lessons.find(x => x.source_project.endsWith("news-story-voice-20261207/" + key));
      expect(entry?.status).toBe("candidate");
      const hits = (await app.call("searchLessons", { query, status: "candidate" })).data as { lessons: Lesson[] };
      expect(hits.lessons.some(x => x.id === entry?.id)).toBe(true);
      expect(pack.lessons.some((x: { id: number }) => x.id === entry?.id)).toBe(false);
    }

    const richness = lessons.find(x => x.source_project.endsWith("visual-richness-20261208/picture-carries-new-information"))!;
    expect(richness.status).toBe("candidate");
    const richnessHits = (await app.call("searchLessons", { query: "画面丰富度", status: "candidate" })).data as { lessons: Lesson[] };
    expect(richnessHits.lessons.some(x => x.id === richness.id)).toBe(true);
    expect(pack.lessons.some((x: { id: number }) => x.id === richness.id)).toBe(false);

    // Simulate retry after the rows were persisted but the completion marker was not.
    close(app);
    rmSync(marker);
    rmSync(colorMarker);
    rmSync(draftMarker);
    rmSync(ballMarker);
    rmSync(tensionMarker);
    rmSync(richnessMarker);
    rmSync(resolve(data, "lesson-pack-news-story-voice-20261207.json"));
    app = await createApplication(root, data);
    expect(await list(app)).toHaveLength(lessons.length);
    await app.call("deleteLesson", { id: style.id });
    await app.call("setLessonStatus", { id: color.id, status: "candidate" });
    close(app);
    app = await createApplication(root, data);
    const reopened = await list(app);
    expect(reopened).toHaveLength(lessons.length - 1);
    expect(reopened.find(x => x.id === color.id)?.status).toBe("candidate");
    expect(reopened.find(x => x.id === style.id)).toBeUndefined();
  } finally {
    close(app);
    await removeTestDirectory(data);
  }
});

test("lesson-pack revisions update only unedited prior content, without inserting removed items", async () => {
  const fixture = mkdtempSync(resolve(root, "work/lesson-revision-"));
  const dir = resolve(fixture, "data");
  const packId = "paper-archive-20261201";
  const target = resolve(fixture, "runtime", "lesson-packs", packId);
  mkdirSync(target, { recursive: true });
  const old = { rule: "原规则", why: "原说明", check_text: "原检查", triggers: ["纵深"], status: "candidate" };
  const digest = createHash("sha256").update(JSON.stringify([old.rule, old.why, old.check_text, old.status, old.triggers])).digest("hex");
  const current = { ...old, rule: "新版规则" };
  const source = (key: string) => `今日三条 / 一份数字，两张日期 · ${packId}/${key}`;
  writeFileSync(resolve(target, "lessons.json"), JSON.stringify({ id: packId, entries: ["pristine", "edited", "removed"].map(key => ({
    ...current, key, previous_version_sha256: digest,
  })) }));
  const app = await createApplication(root, dir, false);
  try {
    const { id } = (await app.call("upsertLesson", { ...old, source_project: source("pristine") })).data as { id: number };
    await app.call("upsertLesson", { ...old, check_text: "我自己的验收步骤", source_project: source("edited") });
    writeFileSync(resolve(dir, `lesson-pack-${packId}.json`), "{}");
    await installBundledLessons(fixture, dir, app.call);
    const lessons = await list(app);
    expect(lessons).toHaveLength(2);
    expect(lessons.find(x => x.id === id)).toMatchObject({ rule: current.rule, status: "candidate" });
    expect(lessons.find(x => x.source_project === source("edited"))).toMatchObject({ rule: old.rule, check_text: "我自己的验收步骤" });
    expect(existsSync(resolve(dir, `lesson-pack-${packId}-r3.json`))).toBe(true);
    await installBundledLessons(fixture, dir, app.call);
    expect(await list(app)).toEqual(lessons);
  } finally {
    close(app);
    await removeTestDirectory(fixture);
  }
});
