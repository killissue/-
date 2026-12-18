import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { directorReferenceSchema, snapshotDirectorReference, type DirectorReference } from "../shared/director-reference";
import { createDemoStoryStage, evaluateStoryStage } from "../shared/story-stage";

const root = resolve(import.meta.dir, "..");
type Shot = { id: number; director_reference?: DirectorReference; director_note?: string; director_sound_resources?:{id:string;title:string}[] };
type ReviewNote = { id: number; req_version: number; director_reference?: DirectorReference; comments: Array<{ director_reference?: DirectorReference }> };

test("director snapshots use saved rehearsal seconds and include only the chosen object and exact authored cue", () => {
  const stage = createDemoStoryStage();
  const pointer = { revision: 1, time: 4.8, object_id: "actor" };
  const reference = snapshotDirectorReference(stage, pointer);
  expect(reference).toMatchObject({ ...pointer, camera: evaluateStoryStage(stage, pointer.time).camera,
    object: { id: "actor", name: "行人", gesture: "wave", cue: "走到门柱前方，转身招手" } });
  expect(snapshotDirectorReference(stage, { ...pointer, time: 4.9 }).object?.cue).toBeUndefined();
  expect(snapshotDirectorReference(stage, { revision: 1, time: 6 }).object).toBeUndefined();
  expect(() => snapshotDirectorReference(stage, { ...pointer, time: 7 })).toThrow("超出");
  expect(() => snapshotDirectorReference(stage, { ...pointer, object_id: "absent" })).toThrow("没有该对象");
  expect(directorReferenceSchema.safeParse({ ...reference, object_id: "post" }).success).toBe(false);
});

test("storyboard and review pin project-local director snapshots through AI handoff, revisions, history and backup", async () => {
  const app = await createApplication(root, testDir("director-references"), false);
  const imported = await createApplication(root, testDir("director-references-backup"), false);
  const call = async <T>(action: string, args: unknown) => (await app.call(action, args)).data as T;
  const project = async (name: string) => (await call<{ id: number }>("createProject", { name, goal: "", script: "" })).id;
  const listShot = (project_id: number) => call<{ scenes: Shot[] }>("listScenes", { project_id });
  try {
    const project_id = await project("导演数据"), foreign_id = await project("其他项目");
    const { id: scene_id } = await call<Shot>("upsertScene", { project_id, slug: "door", title: "进门", intent: "观察招手", dur_frames: 60, motion: "跑到门口" });
    const { id: foreign_scene } = await call<Shot>("upsertScene", { project_id: foreign_id, slug: "other", title: "另一镜", intent: "待规划", dur_frames: 30 });
    const demo = createDemoStoryStage();
    await call("saveStoryStage", { project_id, expected_revision: 0, stage: demo });
    const pointer = { revision: 1, time: 4.8, object_id: "actor" };
    const shot = { project_id, scene_id };
    const source = { director_source: pointer, note: "只参考招手，机位别动" };
    await expect(call("setSceneDirectorReference", { ...shot, ...source, scene_id: foreign_scene })).rejects.toThrow("不属于当前项目");
    await expect(call("setSceneDirectorReference", { project_id: foreign_id, scene_id: foreign_scene, ...source })).rejects.toThrow("修订已变化");
    const attached = await call<Shot>("setSceneDirectorReference", { ...shot, ...source });
    const explicit = snapshotDirectorReference(demo, pointer);
    expect(attached).toEqual({ id: scene_id, director_reference: explicit, director_note: source.note });
    expect((await listShot(project_id)).scenes[0]).toMatchObject({ director_reference: explicit, director_note: source.note, motion: "跑到门口" });

    const sample = {id:"starter-door-knock",title:"金属门环三下"};
    await expect(call("setSceneDirectorReference",{...shot,sound_resource_ids:["public-sign-figure"]})).rejects.toThrow("本地音频");
    await call("setSceneDirectorReference",{...shot,sound_resource_ids:[sample.id]});
    expect((await listShot(project_id)).scenes[0]?.director_sound_resources).toEqual([sample]);
    const sampleOnly = {project_id:foreign_id,scene_id:foreign_scene};
    await call("setSceneDirectorReference",{...sampleOnly,sound_resource_ids:[sample.id]});
    expect((await listShot(foreign_id)).scenes[0]?.director_note).toBeUndefined();

    const { id: run_id } = await call<{ id: number }>("createRun", { project_id });
    await call("claimRun", { id: run_id, claimed_by: "local" });
    const note = { project_id, run_id, kind: "change", text: "第二次招手慢一点", address: "door" };
    await expect(call("createAnnotation", { ...note, director_source: { ...pointer, object_id: "unknown" } })).rejects.toThrow("没有该对象");
    await expect(call("createAnnotation", { ...note, director_source: pointer,
      audio_anchor: { kind: "time", frame: 15, output_ref: "deliverables/voice.mp4" } })).rejects.toThrow("不适用于音频批注");
    const { id } = await call<ReviewNote>("createAnnotation", { ...note, director_source: pointer });
    const focus = () => call<{ annotation: ReviewNote; scene: Shot }>("getRunFocus", { run_id, annotation_id: id });
    const annotations = async () => (await call<{ annotations: ReviewNote[] }>("listAnnotations", { run_id })).annotations;
    expect((await focus()).annotation.director_reference).toEqual(explicit);
    expect((await focus()).scene).toMatchObject({ director_reference: explicit, director_note: source.note, director_sound_resources:[sample] });
    await call("patchStoryStage", { project_id, expected_revision: 1,
      operations: [{ kind: "update_object", id: "actor", changes: { name: "新演员" } }] });
    await expect(call("createAnnotation", { ...note, director_source: pointer })).rejects.toThrow("修订已变化");
    expect((await annotations())[0]?.director_reference).toEqual(explicit);
    expect((await call<{ annotations: ReviewNote[] }>("getRunBrief", { run_id })).annotations[0]?.director_reference).toEqual(explicit);

    const revised = await call<Shot>("setSceneDirectorReference", { ...shot, note: "确认为分镜参考姿态" });
    expect(revised.director_reference).toEqual(explicit);
    expect((await focus()).scene.director_note).toBe(source.note); // Run was already frozen.

    await call("updateAnnotationRequirement", { id, expected_req_version: 1, director_source: { ...pointer, revision: 2 } });
    const updated = (await annotations())[0]!;
    expect(updated.director_reference?.object?.name).toBe("新演员");
    expect(updated.comments[0]?.director_reference).toEqual(explicit);
    await call("updateAnnotationRequirement", { id, expected_req_version: 2, text: "稍慢些" });
    expect((await annotations())[0]?.director_reference).toEqual(updated.director_reference);

    const { json } = await call<{ json: string }>("exportAll", { include_logs: false });
    await imported.call("importAll", { json });
    expect((await imported.call("listAnnotations", { run_id })).data).toEqual({ annotations: await annotations() });
    expect((await imported.call("listScenes", { project_id })).data).toEqual(await listShot(project_id));

    await call("updateAnnotationRequirement", { id, expected_req_version: 3, director_source: null });
    await call("setSceneDirectorReference", { ...shot, director_source: null });
    expect((await annotations())[0]?.director_reference).toBeUndefined();
    expect((await annotations())[0]?.comments[0]?.director_reference).toEqual(explicit);
    expect((await listShot(project_id)).scenes[0]).toMatchObject({ director_note: revised.director_note });
    expect((await listShot(project_id)).scenes[0]?.director_reference).toBeUndefined();
    expect((await listShot(project_id)).scenes[0]?.director_sound_resources).toEqual([sample]);
    await call("setSceneDirectorReference",{...shot,sound_resource_ids:[]});
    expect((await listShot(project_id)).scenes[0]?.director_sound_resources).toBeUndefined();
  } finally {
    app.reader.raw.close(); app.raw.close(); imported.reader.raw.close(); imported.raw.close();
  }
});
