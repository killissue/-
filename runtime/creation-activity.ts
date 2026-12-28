import type { Actions } from "../server/src/actions";

// Only creation operations. Reads, maintenance and preferences have no visual effect.
const actions = {
  projects: ["createProject", "createCreativePathShell", "startCreativePathProject", "updateProject", "saveVersion", "restoreVersion", "importScriptTransition",
    "changeScriptTransition", "createTextReviewNote", "updateTextReviewNote", "importColorScheme",
    "createColorScheme", "selectPalettePreset", "setProjectDesignStack", "setProjectDesignSystem"],
  plan: ["upsertScene", "scaffoldScenesFromStructure", "syncProjectStoryboard", "importRunStoryboard",
    "changeSceneTransition", "attachSceneGuide", "updateSceneResourcePlan", "setSceneDirectorReference"],
  design: ["draftIntentContract", "adjustIntentContract"],
  story: ["saveStoryStage", "patchStoryStage"],
  registry: ["upsertCapability", "proposeCapability", "exportVerifiedSkill"],
  resources: ["saveDesignResource", "collectSketchShapes", "collectReviewMedia"],
  systems: ["createDesignSystem", "forkDesignSystem", "updateDesignSystem", "intakeUnit", "updateUnit",
    "proposeUnitRevision", "promoteReusableUnit"],
  lessons: ["upsertLesson", "setLessonStatus"],
  runs: ["createRun", "startRun", "planRunSteps", "recordRunDecision", "recordRunAttempt",
    "recordRunCheckpoint", "addRunBatch", "recordBatchChecks", "addReceipt", "publishReviewVideoEdit",
    "createAnnotation", "addAnnotationComment", "setAnnotationStatus", "createReview", "recordReviewFinding"],
} satisfies Record<string, (keyof typeof Actions)[]>;

export type { CreationTarget } from "../shared/creation-target";
import type { CreationTarget } from "../shared/creation-target";
const targets = new Map<string, CreationTarget>();
for (const target of Object.keys(actions) as (keyof typeof actions)[]) {
  for (const name of actions[target]) targets.set(name, target);
}

// A single in-memory snapshot for the local desk. No history, polling or per-frame messages.
export function creationActivity(notify: (active: CreationTarget[]) => void) {
  const active = new Map<string | symbol, CreationTarget>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let snapshot: CreationTarget[] = [];
  function publish() {
    const next = [...new Set(active.values())].sort();
    if (next.join() === snapshot.join()) return;
    snapshot = next;
    notify(next);
  }
  function clear(key: string) {
    clearTimeout(timers.get(key));
    timers.delete(key);
    active.delete(key);
  }
  function pulse(target: CreationTarget, key: string = target, duration = 3600) {
    clearTimeout(timers.get(key));
    active.set(key, target);
    timers.set(key, setTimeout(() => { clear(key); publish(); }, duration));
    publish();
  }
  function written(name: string, input: unknown, external: boolean) {
    const args = input as { id?: number; run_id?: number; key?: string; status?: string;
      actor?: string; operation?: { kind?: string } } | null;
    if (["completeRun", "failRun", "handoffRun", "deleteRun"].includes(name)) {
      const prefix = "run:" + (args?.run_id ?? args?.id) + ":";
      for (const key of timers.keys()) if (key.startsWith(prefix)) clear(key);
      publish();
      return;
    }
    if (name === "updateRunStep") {
      const prefix = "run:" + args?.run_id + ":";
      clear(prefix + "recent");
      const key = prefix + "step:" + args?.key;
      // execute-goal already sends a heartbeat every 30s. Expire abandoned steps.
      if (external && args?.status === "running") pulse("runs", key, 75000);
      else { clear(key); publish(); }
      return;
    }
    if (!external || args?.actor === "user") return;
    if (name === "applyDesignSpace") {
      const kind = args?.operation?.kind;
      pulse(kind === "script_relation_graph" ? "projects" : kind === "sketch" ? "sketch" : "design");
      return;
    }
    const target = targets.get(name);
    if (target === "runs") pulse(target, "run:" + (args?.run_id ?? args?.id) + ":recent");
    else if (target) pulse(target);
  }
  async function during<T>(target: CreationTarget, work: () => Promise<T>) {
    const key = Symbol();
    active.set(key, target);
    publish();
    try { return await work(); }
    finally { active.delete(key); publish(); }
  }
  return { written, during, pulse, snapshot: () => snapshot };
}
