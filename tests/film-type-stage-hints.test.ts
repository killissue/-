import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { localSources, projectAssist, runAssist } from "../scripts/local-assist.mjs";
import { FILM_TYPES as FILM_TYPE_DEFS, FILM_TYPE_PRIMARY_FOCUS as FILM_TYPE_PRIMARY_FOCUS_TS, getFilmTypePrimaryFocus as getFilmTypePrimaryFocusTs } from "../shared/film-types";
import {
  FILM_TYPE_PRIMARY_FOCUS, FILM_TYPE_STAGE_HINTS, FILM_TYPE_STAGE_TERMS, FILM_TYPE_STAGES,
  GLOBAL_STAGE_BASELINES, getFilmTypeFocusBundle, getFilmTypeStageHint, getFilmTypeStageTerms, getGlobalStageBaseline,
} from "../shared/film-type-stage-hints.mjs";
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
    const composed = getFilmTypeStageHint(filmType, stage);
    expect(composed).toBeTruthy();
    expect(composed!.startsWith(hint)).toBe(true);
    const assisted = runAssist(briefFor(stage, { film_type: filmType }));
    expect(assisted).toMatchObject({ stage, stageHint: composed, instruction: `${baseInstruction(stage)} ${composed}` });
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

const ACTIVE_FILM_TYPES = [
  "launch", "teaser", "feature-demo", "explainer", "engineering-process",
  "brand", "data-story", "music-video", "social", "creative-short",
] as const;
const FOCUS_STAGES = ["script", "visual", "direction", "review"] as const;
const EXPANDED_STYLE_LEAK = /styleCard|色板|配色|主题色|palette|低饱和|强调色|赛博|暖灰|扁平风|瑞士风|#[0-9a-f]{3,6}/i;
const PROTO_KEYS = ["constructor", "__proto__", "toString"] as const;

test("active film types expose 2–3 primaryFocus items synced with the frozen maps", () => {
  expect(Object.keys(FILM_TYPE_PRIMARY_FOCUS).sort()).toEqual([...ACTIVE_FILM_TYPES].sort());
  expect(Object.keys(FILM_TYPE_PRIMARY_FOCUS_TS).sort()).toEqual([...ACTIVE_FILM_TYPES].sort());
  for (const id of ACTIVE_FILM_TYPES) {
    const def = FILM_TYPE_DEFS.find(item => item.id === id);
    expect(def?.primaryFocus).toBeDefined();
    expect(def!.primaryFocus!.length).toBeGreaterThanOrEqual(2);
    expect(def!.primaryFocus!.length).toBeLessThanOrEqual(3);
    expect(def!.primaryFocus).toEqual(FILM_TYPE_PRIMARY_FOCUS_TS[id]);
    expect(def!.primaryFocus).toEqual(FILM_TYPE_PRIMARY_FOCUS[id]);
    expect(Object.isFrozen(def!.primaryFocus)).toBe(true);
    expect([...(getFilmTypePrimaryFocusTs(id) ?? [])]).toEqual([...(def!.primaryFocus ?? [])]);
    expect(JSON.stringify(def!.primaryFocus)).not.toMatch(EXPANDED_STYLE_LEAK);
  }
  const other = FILM_TYPE_DEFS.find(item => item.id === "other");
  expect(other?.primaryFocus).toBeUndefined();
  expect(getFilmTypePrimaryFocusTs("other")).toEqual([]);
  expect(getFilmTypePrimaryFocusTs("unknown")).toEqual([]);
  expect(Object.isFrozen(getFilmTypePrimaryFocusTs("other"))).toBe(true);
  for (const key of PROTO_KEYS) {
    expect(getFilmTypePrimaryFocusTs(key)).toEqual([]);
  }
  expect(FILM_TYPE_DEFS.find(item => item.id === "creative-short")?.keywords)
    .toEqual(["机制隐喻", "创意短片", "原创设定", "视觉点子"]);
  expect(FILM_TYPE_DEFS.find(item => item.id === "creative-short")?.keywords).not.toContain("短片");
});

test("FILM_TYPE_STAGE_TERMS stay sparse, 1–3 terms, and ignore prototype keys", () => {
  const cells = Object.entries(FILM_TYPE_STAGE_TERMS).flatMap(([filmType, stages]) =>
    Object.entries(stages).map(([stage, terms]) => ({ filmType, stage, terms })));
  expect(cells.length).toBeGreaterThan(10);
  for (const { filmType, stage, terms } of cells) {
    expect((ACTIVE_FILM_TYPES as readonly string[]).includes(filmType)).toBe(true);
    expect((FOCUS_STAGES as readonly string[]).includes(stage)).toBe(true);
    expect(terms.length).toBeGreaterThanOrEqual(1);
    expect(terms.length).toBeLessThanOrEqual(3);
    expect(Object.isFrozen(terms)).toBe(true);
    expect([...getFilmTypeStageTerms(filmType, stage)]).toEqual([...terms]);
    expect(terms.join(" ")).not.toMatch(EXPANDED_STYLE_LEAK);
  }
  expect(getFilmTypeStageTerms("other", "script")).toEqual([]);
  expect(getFilmTypeStageTerms("explainer", "production")).toEqual([]);
  expect(getFilmTypeStageTerms("music-video", "script")).toEqual([]);
  for (const key of PROTO_KEYS) {
    expect(getFilmTypeStageTerms(key, "script")).toEqual([]);
    expect(getFilmTypeStageTerms("explainer", key)).toEqual([]);
    expect(getFilmTypeFocusBundle(key, "script")).toEqual({ primary: [], stage: [], keys: [] });
    expect(getFilmTypeFocusBundle("explainer", key).stage).toEqual([]);
    expect(getGlobalStageBaseline(key)).toBeNull();
  }
});

test("expanded style-leak regex covers primary focus, stage terms and global baselines", () => {
  for (const terms of Object.values(FILM_TYPE_PRIMARY_FOCUS)) {
    expect(terms.join(" ")).not.toMatch(EXPANDED_STYLE_LEAK);
  }
  for (const stages of Object.values(FILM_TYPE_STAGE_TERMS)) {
    for (const terms of Object.values(stages)) {
      expect((terms ?? []).join(" ")).not.toMatch(EXPANDED_STYLE_LEAK);
    }
  }
  for (const baseline of Object.values(GLOBAL_STAGE_BASELINES)) {
    expect(baseline).not.toMatch(EXPANDED_STYLE_LEAK);
  }
});

test("getFilmTypeFocusBundle is non-accumulating and emits observable keys", () => {
  const script = getFilmTypeFocusBundle("explainer", "script");
  const direction = getFilmTypeFocusBundle("explainer", "direction");
  const production = getFilmTypeFocusBundle("explainer", "production");
  expect([...script.primary]).toEqual([...(FILM_TYPE_PRIMARY_FOCUS.explainer ?? [])]);
  expect(script.stage).toEqual(getFilmTypeStageTerms("explainer", "script"));
  expect(script.keys).toEqual(["film_type:explainer:primary", "stage:script:terms"]);
  expect(direction.stage).toEqual(getFilmTypeStageTerms("explainer", "direction"));
  expect(direction.stage).not.toEqual(script.stage);
  expect(direction.keys).toEqual(["film_type:explainer:primary", "stage:direction:terms"]);
  expect(production.stage).toEqual([]);
  expect(production.keys).toEqual(["film_type:explainer:primary"]);
  expect(production.primary).toEqual(script.primary);
  const assisted = runAssist(briefFor("script", { film_type: "explainer" }));
  expect(assisted.instruction).toBe(`${BASE.script} ${getFilmTypeStageHint("explainer", "script")}`);
  expect(assisted.stageHint).toBe(getFilmTypeStageHint("explainer", "script"));
  expect(assisted.focusBundle).toEqual(script);
  const visualExplainer = runAssist(briefFor("visual", { film_type: "explainer" }));
  expect(visualExplainer.instruction).toBe(BASE.visual);
  expect(visualExplainer).not.toHaveProperty("stageHint");
  expect(visualExplainer.focusBundle?.keys).toEqual(["film_type:explainer:primary"]);
  const other = runAssist(briefFor("script", { film_type: "other" }));
  expect(other.instruction).toBe(BASE.script);
  expect(other).not.toHaveProperty("focusBundle");
});

test("FILM_TYPE_PRIMARY_FOCUS has a single frozen source reused by film-types.ts", () => {
  expect(FILM_TYPE_PRIMARY_FOCUS_TS).toBe(FILM_TYPE_PRIMARY_FOCUS);
  expect(getFilmTypePrimaryFocusTs).toBeDefined();
  expect(Object.isFrozen(FILM_TYPE_PRIMARY_FOCUS)).toBe(true);
  expect(Object.isFrozen(FILM_TYPE_PRIMARY_FOCUS_TS)).toBe(true);
  for (const id of ACTIVE_FILM_TYPES) {
    expect(Object.isFrozen(FILM_TYPE_PRIMARY_FOCUS[id])).toBe(true);
    expect(FILM_TYPE_PRIMARY_FOCUS_TS[id]).toBe(FILM_TYPE_PRIMARY_FOCUS[id]);
    expect([...getFilmTypePrimaryFocusTs(id)]).toEqual([...FILM_TYPE_PRIMARY_FOCUS[id]!]);
    expect(JSON.stringify(FILM_TYPE_PRIMARY_FOCUS[id])).not.toMatch(EXPANDED_STYLE_LEAK);
  }
});

test("stored stage hints no longer repeat GLOBAL_STAGE_BASELINES clauses", () => {
  const baselineNeedles = [
    "次要标签在 720p H.264 压缩后仍须可读",
    "次要清单与标签在 720p H.264 压缩后仍须可读",
    "次要标签须在 720p H.264 交付压缩后仍可读",
    "次要清单与标签须在 720p H.264 交付压缩后仍可读",
    "次要标签在 720p 压缩后仍可读",
    "先区分技术缺陷和方向变更",
    "绑定新批次证据，不沿用过期检查",
    "技术检查、可观察核对和人工判断分开记录",
    "独立目录导出后用 ffprobe 与关键帧取证，再 1:1 交付",
  ];
  let duplicated = 0;
  for (const [filmType, stages] of Object.entries(FILM_TYPE_STAGE_HINTS)) {
    for (const [stage, hint] of Object.entries(stages)) {
      for (const needle of baselineNeedles) {
        if (hint.includes(needle)) duplicated += 1;
      }
      const composed = getFilmTypeStageHint(filmType, stage)!;
      const baseline = getGlobalStageBaseline(stage);
      if (baseline) expect(composed).toContain(baseline.replace(/。$/, ""));
      expect(composed).not.toMatch(STYLE_LEAK);
    }
  }
  expect(duplicated).toBe(0);
  expect(getFilmTypeStageHint("feature-demo", "visual")).toMatch(/720p/);
  expect(getFilmTypeStageHint("data-story", "production")).toMatch(/720p/);
  expect(getFilmTypeStageHint("explainer", "review")).toMatch(/技术检查/);
  expect(getFilmTypeStageHint("social", "delivery")).toMatch(/ffprobe/);
  expect(FILM_TYPE_STAGE_HINTS["creative-short"]?.revision).toContain("仅涉及声音的批注");
  expect(FILM_TYPE_STAGE_HINTS["data-story"]?.review).toMatch(/720p/);
});

test("GLOBAL_STAGE_BASELINES covers the four universal engineering rules", () => {
  expect(Object.keys(GLOBAL_STAGE_BASELINES).sort()).toEqual(["delivery", "production", "review", "revision", "visual"]);
  expect(getGlobalStageBaseline("visual")).toMatch(/720p/);
  expect(getGlobalStageBaseline("visual")).toMatch(/H\.264/);
  expect(getGlobalStageBaseline("production")).toMatch(/720p/);
  expect(getGlobalStageBaseline("production")).toMatch(/H\.264/);
  expect(getGlobalStageBaseline("revision")).toMatch(/技术缺陷/);
  expect(getGlobalStageBaseline("revision")).toMatch(/方向变更/);
  expect(getGlobalStageBaseline("revision")).toMatch(/新批次/);
  expect(getGlobalStageBaseline("review")).toMatch(/技术检查/);
  expect(getGlobalStageBaseline("review")).toMatch(/可观察/);
  expect(getGlobalStageBaseline("review")).toMatch(/人工/);
  expect(getGlobalStageBaseline("delivery")).toMatch(/ffprobe/);
  expect(getGlobalStageBaseline("delivery")).toMatch(/关键帧/);
  expect(getGlobalStageBaseline("delivery")).toMatch(/1:1/);
  expect(getGlobalStageBaseline("script")).toBeNull();
  expect(getGlobalStageBaseline("direction")).toBeNull();
});
