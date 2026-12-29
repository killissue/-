import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { localSources, projectAssist, runAssist } from "../scripts/local-assist.mjs";
import { FILM_TYPE_STAGE_HINTS, FILM_TYPE_STAGES, getFilmTypeStageHint } from "../shared/film-type-stage-hints.mjs";
import { masterPolicy, masterReview } from "../shared/master-review.mjs";

const BASE = {
  script: "核对主题和已确认的事实，先写观众能理解的因果关系。只采用剧本风格，保留用户指定原句。",
  visual: "确定每镜的视线落点和可见变化。按项目帧率核对分镜连续性，保存场景后再冻结执行单。",
  direction: "核对构图、动作接点、镜头方向和声画节奏。先试一处最难的转场。",
  production: "按冻结场景和明确指定的资源制作。先验证代表镜头，再检查帧数、画幅与音画同步。",
  reverse: "分开记录画面手法和剧本规律。仅用对应原片、有效标注和证据时间，不把原故事写进风格。",
  revision: "定位最新批注的版本、画面和要求，保留未要求变化的部分。新批次重新验证。",
  review: "按批次核对交付文件和未处理批注。技术检查与人工验收分别记录。",
  delivery: "检查本批视频、音轨、帧率、时长和播放器可读性。交付后保留证据，等待人工验收。",
} as const satisfies Record<(typeof FILM_TYPE_STAGES)[number], string>;

function baseInstruction(stage: string) {
  return BASE[stage as keyof typeof BASE];
}

const FILM_TYPES = [
  "launch", "teaser", "feature-demo", "explainer", "engineering-process",
  "brand", "data-story", "music-video", "social", "creative-short", "other",
] as const;

const STYLE_LEAK = /styleCard|色板|配色|主题色|palette|低饱和|强调色/i;

function briefFor(stage: string, film?: Record<string, unknown>) {
  return { project_id: 7, inferred_stage: stage, ...film };
}

test("configured film-type stage cells inject the exact hint and stay free of style prescriptions", () => {
  const cells = Object.entries(FILM_TYPE_STAGE_HINTS).flatMap(([filmType, stages]) =>
    Object.entries(stages).map(([stage, hint]) => ({ filmType, stage, hint })));
  expect(cells.length).toBeGreaterThan(20);
  for (const { filmType, stage, hint } of cells) {
    expect(FILM_TYPE_STAGES).toContain(stage);
    expect(hint.split(/[。！？]/).filter(Boolean).length).toBeLessThanOrEqual(2);
    expect(hint).not.toMatch(STYLE_LEAK);
    expect(getFilmTypeStageHint(filmType, stage)).toBe(hint);
    const assisted = runAssist(briefFor(stage, { film_type: filmType }));
    expect(assisted).toMatchObject({ stage, stageHint: hint, instruction: `${baseInstruction(stage)} ${hint}` });
  }
});

test("unconfigured cells, missing film type and unknown film type leave the base instruction unchanged", () => {
  for (const stage of FILM_TYPE_STAGES) {
    const bare = runAssist(briefFor(stage));
    expect(bare.instruction).toBe(baseInstruction(stage));
    expect(bare).not.toHaveProperty("stageHint");
    for (const filmType of [...FILM_TYPES, "", "documentary", "unknown"]) {
      const hint = getFilmTypeStageHint(filmType, stage);
      const assisted = runAssist(briefFor(stage, { film_type: filmType, filmType }));
      if (hint) {
        expect(assisted.instruction).toBe(`${baseInstruction(stage)} ${hint}`);
      } else {
        expect(assisted.instruction).toBe(baseInstruction(stage));
        expect(assisted).not.toHaveProperty("stageHint");
      }
    }
    expect(runAssist(briefFor(stage, { film_type: "explainer" })).instruction === baseInstruction(stage)
      || Boolean(getFilmTypeStageHint("explainer", stage))).toBe(true);
  }
  expect(getFilmTypeStageHint(null, "script")).toBeNull();
  expect(getFilmTypeStageHint("explainer", "imagination")).toBeNull();
  expect(runAssist(briefFor("visual", { film_type: "explainer" })).instruction).toBe(BASE.visual);
  expect(runAssist(briefFor("script", { film_type: "launch" })).instruction).toBe(BASE.script);
  expect(runAssist(briefFor("delivery", { film_type: "brand" })).instruction).toBe(BASE.delivery);
});

test("prototype keys never match or leak a film-type stage hint", () => {
  const protoKeys = ["toString", "constructor", "__proto__", "valueOf", "hasOwnProperty"] as const;
  for (const filmType of protoKeys) {
    expect(Object.hasOwn(FILM_TYPE_STAGE_HINTS, filmType)).toBe(false);
    for (const stage of [...FILM_TYPE_STAGES, ...protoKeys]) {
      expect(getFilmTypeStageHint(filmType, stage)).toBeNull();
    }
    for (const stage of FILM_TYPE_STAGES) {
      const assisted = runAssist(briefFor(stage, { film_type: filmType, filmType }));
      expect(assisted.instruction).toBe(baseInstruction(stage));
      expect(assisted).not.toHaveProperty("stageHint");
    }
  }
  for (const [filmType, stageMap] of Object.entries(FILM_TYPE_STAGE_HINTS)) {
    for (const stage of protoKeys) {
      expect(Object.hasOwn(stageMap, stage)).toBe(false);
      expect(getFilmTypeStageHint(filmType, stage)).toBeNull();
    }
  }
});

test("Stage 4C empirical findings stay in the sparse structural hints", () => {
  for (const filmType of ["feature-demo", "engineering-process", "data-story"] as const) {
    for (const stage of ["visual", "production", "review"] as const) {
      expect(getFilmTypeStageHint(filmType, stage)).toMatch(/720p/);
    }
  }
  expect(getFilmTypeStageHint("data-story", "visual")).toMatch(/清掉上一层数据/);
  expect(getFilmTypeStageHint("data-story", "visual")).toMatch(/不压数据点/);
  expect(getFilmTypeStageHint("data-story", "production")).toMatch(/清掉上一数据层/);
  expect(getFilmTypeStageHint("data-story", "production")).toMatch(/不得裁切或压点/);
  expect(getFilmTypeStageHint("data-story", "review")).toMatch(/转场是否清层/);
  expect(getFilmTypeStageHint("data-story", "review")).toMatch(/不压点且不裁切/);
  expect(getFilmTypeStageHint("teaser", "review")).toMatch(/0\.6–0\.8 秒静音/);
  expect(getFilmTypeStageHint("teaser", "review")).toMatch(/最终混流 MP4 音轨/);
  expect(getFilmTypeStageHint("teaser", "delivery")).toMatch(/0\.6–0\.8 秒静音/);
  expect(getFilmTypeStageHint("teaser", "delivery")).toMatch(/最终混流 MP4 音轨/);
});

test("feature-demo interaction findings stay in the sparse structural hints", () => {
  expect(getFilmTypeStageHint("feature-demo", "visual")).toMatch(/720p/);
  expect(getFilmTypeStageHint("feature-demo", "visual")).toMatch(/可感知反馈/);
  expect(getFilmTypeStageHint("feature-demo", "visual")).toMatch(/局部聚焦/);
  expect(getFilmTypeStageHint("feature-demo", "direction")).toMatch(/可感知反馈/);
  expect(getFilmTypeStageHint("feature-demo", "direction")).toMatch(/因果顺序/);
  expect(getFilmTypeStageHint("feature-demo", "direction")).toMatch(/整屏同时硬切/);
  expect(getFilmTypeStageHint("feature-demo", "production")).toMatch(/720p/);
  expect(getFilmTypeStageHint("feature-demo", "production")).toMatch(/因果顺序/);
  expect(getFilmTypeStageHint("feature-demo", "review")).toMatch(/720p/);
  expect(getFilmTypeStageHint("feature-demo", "review")).toMatch(/可感知反馈/);
  expect(getFilmTypeStageHint("feature-demo", "review")).toMatch(/局部聚焦/);
  expect(getFilmTypeStageHint("feature-demo", "review")).toMatch(/因果/);
  expect(getFilmTypeStageHint("feature-demo", "script")).toBeNull();
  expect(getFilmTypeStageHint("feature-demo", "revision")).toBeNull();
  expect(getFilmTypeStageHint("feature-demo", "delivery")).toBeNull();
  expect(runAssist(briefFor("direction", { film_type: "feature-demo" })).instruction)
    .toBe(`${BASE.direction} ${getFilmTypeStageHint("feature-demo", "direction")}`);
  expect(getFilmTypeStageHint("engineering-process", "direction")).toMatch(/120 BPM/);
  expect(getFilmTypeStageHint("launch", "direction")).toMatch(/120 BPM/);
  expect(runAssist(briefFor("direction", { film_type: "engineering-process" })).instruction)
    .toBe(`${BASE.direction} ${getFilmTypeStageHint("engineering-process", "direction")}`);
});

test("projectAssist injects only the matching film-type hint and keeps review isolation", async () => {
  const calls: string[] = [];
  const state = { film_type: "data-story", mode: "production" };
  const source = () => localSources(async (name: string) => {
    calls.push(name);
    switch (name) {
      case "listProjects":
        return { projects: [{ id: 7, name: "数据", project_mode: state.mode, goal: "讲清一组对比", latest_version_no: 1, film_type: state.film_type }] };
      case "getProject":
        return { project: { film_type: state.film_type }, versions: [{ version_no: 1, script: "先给出基线" }], runs: { latest: null } };
      case "getProjectTextReview":
        return { notes: [] };
      case "listScenes":
        return { fps: 30, formats: ["16:9"], scenes: [{ id: 3, title: "对比", slug: "intro", dur_frames: 60, guides: [], marks: [] }] };
      case "getProjectDesignStack":
        return { stage_style: { phases: { visual: [{ id: 1, rule: "视觉钉选", check: "核对" }] } } };
      case "listSceneResourcePlans":
        return { plans: [] };
      case "listGuides":
        return { guides: [] };
      case "listCapabilities":
        return { capabilities: [] };
      case "listDesignUnits":
        return { total: 0, units: [] };
      case "searchLessons":
        return { lessons: [], total: 0 };
      default:
        throw Error("意外调用 " + name);
    }
  }, async (path: string) => {
    calls.push(path);
    if (path.endsWith("catalog.json")) return Response.json({ resources: [] });
    return new Response("指南");
  });

  const visual = await projectAssist({ projectId: 7, stage: "visual", query: "比例对照" }, source()) as {
    instruction: string; stageHint?: string; pinned?: unknown; candidates?: unknown;
  };
  const visualHint = getFilmTypeStageHint("data-story", "visual")!;
  expect(visual.stageHint).toBe(visualHint);
  expect(visual.instruction.startsWith(`${BASE.visual} ${visualHint}`)).toBe(true);
  expect(visual.pinned).toEqual([{ id: 1, rule: "视觉钉选", check: "核对" }]);

  calls.length = 0;
  const review = await projectAssist({ projectId: 7, stage: "review", query: "比例对照" }, source()) as {
    instruction: string; stageHint?: string; pinned?: unknown; candidates?: unknown; lookup?: unknown;
  };
  const reviewHint = getFilmTypeStageHint("data-story", "review")!;
  expect(review.instruction).toBe(`${BASE.review} ${reviewHint}`);
  expect(review).not.toHaveProperty("pinned");
  expect(review).not.toHaveProperty("candidates");
  expect(review).not.toHaveProperty("lookup");
  expect(calls).not.toContain("getProjectDesignStack");
  expect(calls.some(item => item.includes("searchLessons") || item.includes("catalog.json"))).toBe(false);

  for (const stage of ["revision", "delivery"] as const) {
    calls.length = 0;
    state.film_type = "social";
    const isolated = await projectAssist({ projectId: 7, stage, query: "安全区" }, source()) as {
      instruction: string; pinned?: unknown; candidates?: unknown; lookup?: unknown;
    };
    const hint = getFilmTypeStageHint("social", stage);
    expect(isolated.instruction).toBe(hint ? `${BASE[stage]} ${hint}` : BASE[stage]);
    expect(isolated).not.toHaveProperty("pinned");
    expect(isolated).not.toHaveProperty("candidates");
    expect(isolated).not.toHaveProperty("lookup");
    expect(calls).not.toContain("getProjectDesignStack");
  }

  state.film_type = "";
  const untyped = await projectAssist({ projectId: 7, stage: "visual" }, source()) as { instruction: string };
  expect(untyped.instruction).toBe(BASE.visual);
  expect(untyped).not.toHaveProperty("stageHint");
});

test("getRunBrief passes frozen or live film_type through to runAssist", async () => {
  const app = await createApplication(resolve(import.meta.dir, ".."), testDir("stage-hint-brief"), false);
  const call = async (name: string, args: unknown) => (await app.call(name, args)).data as any;
  try {
    const { id: project_id } = await call("createProject", { name: "讲解", goal: "讲清流程", script: "先问为什么" });
    await call("upsertScene", { project_id, slug: "intro", intent: "提出问题" });
    const untyped = await call("createRun", { project_id });
    expect((await call("getRunBrief", { run_id: untyped.id })).film_type).toBeUndefined();
    expect(runAssist({ ...(await call("getRunBrief", { run_id: untyped.id, auto_guidance: true })), inferred_stage: "script" }).instruction)
      .toBe(BASE.script);

    await call("setProjectFilmType", { project_id, film_type: "explainer" });
    const live = await call("getRunBrief", { run_id: untyped.id, auto_guidance: true });
    expect(live.film_type).toBe("explainer");
    const liveAssist = runAssist({ ...live, inferred_stage: "script" });
    expect(liveAssist.instruction).toBe(`${BASE.script} ${getFilmTypeStageHint("explainer", "script")}`);

    const typed = await call("createRun", { project_id });
    await call("setProjectFilmType", { project_id, film_type: "social" });
    const frozen = await call("getRunBrief", { run_id: typed.id, auto_guidance: true });
    expect(frozen.film_type).toBe("explainer");
    expect(runAssist({ ...frozen, inferred_stage: "review" }).instruction)
      .toBe(`${BASE.review} ${getFilmTypeStageHint("explainer", "review")}`);
    expect(runAssist({ ...frozen, inferred_stage: "visual" }).instruction).toBe(BASE.visual);
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});

test("master review v2 keeps blank, missing, failed and superseded evidence pending", () => {
  const pack = { project: { goal: "保留主体" }, checks: ["主体"], master_review: masterPolicy };
  const review = (batch: unknown, status = "running", escalated = false) =>
    masterReview(pack, batch, null, status, escalated).master_review!;
  expect(review({ id: "b", checks: [{ check: "主体", result: "pass" }] }).pending).toEqual(["主体"]);
  expect(review({ id: "b", checks: [{ check: "主体", result: "pass", evidence: null }] }).pending).toEqual(["主体"]);
  expect(review({ id: "b", checks: [{ check: "主体", result: "pass", evidence: "  " }] }).pending).toEqual(["主体"]);
  expect(review({ id: "b", checks: [{ check: "主体", result: "fail", evidence: "old.mp4" }] })).toMatchObject({
    phase: "retest", pending: ["主体"], failed: ["主体"],
  });
  expect(review({ id: "next", checks: [] })).toMatchObject({ phase: "verify", pending: ["主体"], failed: [] });
  expect(review({ id: "b", checks: [{ check: "主体", result: "pass", evidence: "now.mp4" }] }).pending).toEqual([]);
  expect(review(null, "running", true).phase).toBe("retest");
});
