import { expect, test } from "bun:test";
import { creationActivity, type CreationTarget } from "../runtime/creation-activity";

test("creation indicators use only successful external creative actions, not reads or manual edits", () => {
  const events: CreationTarget[][] = [];
  const desk = creationActivity(next => events.push(next));
  desk.written("listScenes", {}, true);
  desk.written("updatePreferences", {}, true);
  desk.written("saveVersion", {}, false);
  desk.written("applyDesignSpace", { actor: "user", operation: { kind: "sketch" } }, true);
  expect(events).toHaveLength(0);
  desk.written("upsertScene", {}, true);
  desk.written("upsertScene", {}, true);
  expect(events).toEqual([["plan"]]);
  desk.written("applyDesignSpace", { actor: "ai", operation: { kind: "sketch" } }, true);
  desk.written("saveDesignResource", {}, true);
  desk.written("upsertCapability", {}, true);
  desk.written("upsertLesson", {}, true);
  desk.written("createDesignSystem", {}, true);
  expect(desk.snapshot()).toEqual(["lessons", "plan", "registry", "resources", "sketch", "systems"]);
});

test("parallel goals use existing heartbeats and release independently on hold or termination", () => {
  const events: CreationTarget[][] = [];
  const desk = creationActivity(next => events.push(next));
  const step = (run_id: number, status: string) => desk.written("updateRunStep", { run_id, key: "clip", status }, true);
  desk.written("startRun", { id: 1 }, true);
  step(1, "running");
  step(1, "running");
  step(2, "running");
  step(2, "waiting");
  expect(events).toEqual([["runs"]]);
  desk.written("failRun", { id: 1 }, true);
  expect(events).toEqual([["runs"], []]);
});

test("overlapping AI calls stay lit until the last request finishes, including failures", async () => {
  const events: CreationTarget[][] = [];
  const desk = creationActivity(next => events.push(next));
  await desk.during("projects", async () => {
    await expect(desk.during("projects", async () => { throw Error("cancelled"); })).rejects.toThrow("cancelled");
    expect(events).toEqual([["projects"]]);
  });
  expect(events).toEqual([["projects"], []]);
});
