import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { isWiredUnverified } from "../server/src/actions/lib/capability";
import { DEFAULT_PREFERENCES } from "../shared/preferences";

const root = resolve(import.meta.dir, "..");
const cap = {
  slug: "nonexistent-probe", name: "不存在的试用接口", kind: "tool", version: "0",
  description: "真实不存在", repo_url: "", license: "", attribution: "",
  interfaces: [], inputs: "", outputs: "", checks: ["探针返回 ok"], triggers: ["明度探针"], notes: "",
};

test("wired 上门：无证据拒绝、默认仅登记、附证据可升级、存量标注未核验", async () => {
  const app = await createApplication(root, testDir("wired-gate"), false);
  try {
    await expect(app.call("upsertCapability", { ...cap, status: "wired" })).rejects.toThrow("须附证据");
    await expect(app.call("upsertCapability", { ...cap, status: "wired", wired_evidence: { kind: "batch", ref: "no-such-batch" } }))
      .rejects.toThrow("批次不存在");
    const manual = (await app.call("upsertCapability", { ...cap })).data as { id: number; status: string };
    expect(manual.status).toBe("registered-manual");
    const wired = (await app.call("upsertCapability", {
      ...cap, id: manual.id, status: "wired", wired_evidence: { kind: "probe", ref: "probe-20261227 ok" },
    })).data as { status: string };
    expect(wired.status).toBe("wired");
    const listed = (await app.call("listCapabilities", { query: "明度探针" })).data as {
      capabilities: { wired_evidence?: { kind: string }; wired_unverified?: boolean; notes: string }[] };
    expect(listed.capabilities[0]!.wired_evidence?.kind).toBe("probe");
    expect(listed.capabilities[0]!.wired_unverified).toBeUndefined();
    expect(listed.capabilities[0]!.notes).not.toContain("wired-evidence");
    // 存量 wired 无证据：不降级，但标注未核验。
    expect(isWiredUnverified({ status: "wired", notes: "" })).toBe(true);
    expect(isWiredUnverified({ status: "wired", notes: "[wired-evidence:user:用户确认]" })).toBe(false);
  } finally { app.raw.close(); }
});

test("双池召回合并：推送推的明度经验，想象池问明度召回同一条", async () => {
  const app = await createApplication(root, testDir("pool-lesson-recall"), false);
  try {
    const lesson = (await app.call("upsertLesson", {
      rule: "相邻元素先拉开明度分离 ΔL≥0.15，色相不能替代明度差",
      why: "等明度相邻元素会糊成一片", check_text: "灰度图检查三帧可读",
      triggers: ["明度分离"], status: "verified", source_project: "三件验收",
    })).data as { id: number };
    const project = (await app.call("createProject", {
      name: "明度验收", goal: "做一支讲明度分离的短片", script: "",
    })).data as { id: number };
    const run = (await app.call("createRun", {
      scene_skip_reason: "仅测试双池经验召回，无需制作画面", project_id: project.id,
    })).data as { id: number; resource_push: { ref: string }[] };
    await app.call("planRunSteps", { run_id: run.id, steps: [{ key: "draw", title: "明度分离画面绘制" }] });
    const claim = (await app.call("claimRun", { id: run.id, claimed_by: "test" })).data as {
      resource_push: { ref: string }[] };
    const pushed = [...run.resource_push, ...claim.resource_push].map(item => item.ref);
    expect(pushed).toContain("lesson:" + lesson.id);
    await app.call("startRun", { id: run.id });
    await app.call("updateRunStep", { run_id: run.id, key: "draw", status: "running", note: "双池召回验收" });
    const activated = (await app.call("activateRunPool", {
      run_id: run.id, key: "draw", pool: "imagination", task: "明度分离场景怎么做",
    })).data as { activation: { lesson_reference?: { items: { id: number; also_pushed?: boolean }[] } } };
    const item = activated.activation.lesson_reference?.items.find(entry => entry.id === lesson.id);
    expect(item).toBeDefined();
    expect(item!.also_pushed).toBe(true);
  } finally { app.raw.close(); }
});

test("今天页三步为默认面，账本下沉一层不删功能", () => {
  expect(DEFAULT_PREFERENCES.start_page).toBe("overview");
  const nav = readFileSync(resolve(root, "client/src/SectionNavigation.tsx"), "utf8");
  expect(nav.indexOf('label: "今天"')).toBeLessThan(nav.indexOf('label: "项目"'));
  const overview = readFileSync(resolve(root, "client/src/OverviewDashboard.tsx"), "utf8");
  expect(overview).toContain("<h1>今天</h1>");
  expect(overview.indexOf("<TodayWorkspace")).toBeLessThan(overview.indexOf("dashboard-ledger"));
  expect(overview).toContain("制作账本");
  const panel = readFileSync(resolve(root, "client/src/CreativeChainPanel.tsx"), "utf8");
  for (const label of ["写想法", "审片批注", "行 / 不行"]) expect(panel).toContain(label);
});
