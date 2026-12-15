import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright";
import { directorDrawCall, runDrawing } from "../scripts/ai-draw.mjs";

const temporary = await mkdtemp(resolve(tmpdir(), "director-continuity-"));
const port = process.env.DIRECTOR_DRAW_PORT || "18893";
const base = "http://127.0.0.1:" + port;
const output = process.env.DIRECTOR_DRAW_PROOF;
const spec = JSON.parse(await readFile(process.env.DIRECTOR_DRAW_SPEC || "scripts/examples/ai-draw-perihelion.json", "utf8"));
const service = spawn(process.env.DIRECTOR_TEST_BUN || resolve("node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], {
  env: { ...process.env, DIRECTOR_PORT: port, DIRECTOR_DATA_DIR: resolve(temporary, "data"), DIRECTOR_DELIVERABLES_DIR: resolve(temporary, "deliverables") },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "", browser;
for (const stream of [service.stdout, service.stderr]) stream.on("data", chunk => logs += chunk);
let startupError;
service.once("error", error => { startupError = error; });
const exit = new Promise(done => service.once("close", done));
const call = (action, args) => directorDrawCall(action, args, base);

try {
  for (let i = 0; ; i++) {
    const health = await fetch(base + "/api/health").then(r => r.json()).catch(() => null);
    if (health?.pid === service.pid) break;
    if (i === 149 || service.exitCode !== null || startupError) throw Error("导演台启动失败\n" + (startupError ?? logs));
    await wait(100);
  }
  if (output) await mkdir(output, { recursive: true });
  const { id: project_id } = await call("createProject", { name: "近日点 · 连续作画验收", goal: "中间帧继承、锁和片段边界", script: "保留探测器绑定，随后交还画布。" });
  const read = () => call("getDesignSpace", { project_id });
  const apply = async (operation, actor = "user") => call("applyDesignSpace", { project_id, expected_revision: (await read()).revision, actor, operation });
  const send = (step, sketch_id = "repro", session_id = "session-repro") => apply({ kind: "sketch_draw", sketch_id, session_id, step }, "ai");
  const stroke = (step_id, frame, fields) => send({ phase: "stroke", step_id, label: step_id, frame, ...fields });

  const original = {
    ...spec.strokes[3].shapes.find(s => s.id === "beacon"), x: 20,
    references: { resources: [{ id: "orbital-guide", title: "轨道标记" }], skills: ["orbital-motion"] },
    locks: { position: false, color: true, order: true },
  };
  const marked = { ...original, id: "guide", name: "固定导航标", x: 10, locks: { ...original.locks, position: true } };
  const other = { ...original, id: "second", name: "第二片段", x: 72 };
  const initial = {
    title: "最小复现 · 双片段", anchor: { kind: "frame", frame: 17 }, aspect: "wide", fps: 24, frames: 60,
    sections: [{ id: "first", start: 0, end: 25 }, { id: "second", start: 35, end: 45 }],
    keyframes: [
      { id: "zero", frame: 0, section_id: "first", background: "#192735", lockBackground: true, note: "锁定背景", shapes: [original, marked] },
      { id: "end", frame: 25, section_id: "first", background: "#314755", lockBackground: false, note: "", shapes: [{ ...original, x: 70 }, marked] },
      { id: "other", frame: 35, section_id: "second", background: "#151c23", lockBackground: false, note: "", shapes: [other] },
    ],
  };
  await apply({ kind: "sketch", sketch_id: "repro", sketch: initial });
  const executablePath = process.env.DIRECTOR_DRAW_BROWSER;
  browser = await chromium.launch(executablePath ? { executablePath, args: ["--no-sandbox"] } : { channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1540, height: 1160 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base + "/?module=design&designView=sketch&project=" + project_id);
  const canvas = page.getByRole("region", { name: "关键帧草图" });
  const svg = canvas.locator(".sketch-stage > svg");
  const beacon = svg.locator('[data-shape="beacon"]');
  const proof = async name => { if (output) await page.screenshot({ path: resolve(output, name + ".png"), animations: "disabled" }); };
  await beacon.waitFor();
  await svg.evaluate(node => { node.dataset.qa = "shared"; });
  await canvas.locator(".sketch-keyframes > summary").click();
  const scrub = canvas.getByRole("slider", { name: "草图编辑播放头" });
  await scrub.focus();
  for (let i = 0; i < 12; i++) await scrub.press("ArrowRight");
  assert.match(await beacon.getAttribute("transform"), /^translate\(440 /);
  await proof("native-01-interpolated");
  await send({ phase: "begin" });
  const middle = { updates: [{ id: original.id, changes: { y: 45 } }] };
  if (process.env.DIRECTOR_DRAW_EXPECT_OLD === "1") {
    await assert.rejects(stroke("old-middle", 12, middle), /不在当前帧/);
    const onlyNew = await stroke("old-add", 12, { shapes: [{ ...other, id: "old-new" }] });
    assert.deepEqual(onlyNew.state.sketches[0].sketch.keyframes.find(f => f.frame === 12).shapes.map(s => s.id), ["old-new"]);
    await canvas.getByText(/old-add/).waitFor();
    assert.equal(await beacon.count(), 0);
    await proof("native-00-add-loses-layers");
    console.log("原版 Chromium 复现：第 12 帧实际显示探测器（x=44），作画动作拒绝修改，仅新增则使原图层消失。");
  } else {
    const before = await read();
    await assert.rejects(stroke("illegal-position", 12, { updates: [{ id: marked.id, changes: { x: 12 } }] }), /锁定/);
    await assert.rejects(stroke("illegal-color", 12, { updates: [{ id: original.id, changes: { fill: "#ffffff" } }] }), /锁定/);
    await assert.rejects(stroke("illegal-background", 12, { background: "#ccddff" }), /锁定/);
    await assert.rejects(stroke("illegal-gap", 30, { shapes: [other] }), /片段外/);
    await assert.rejects(stroke("illegal-tail", 50, { shapes: [other] }), /片段外/);
    assert.equal((await read()).revision, before.revision);
    const saved = await stroke("refine-midpoint", 12, middle);
    const edited = saved.state.sketches[0].sketch.keyframes.find(f => f.frame === 12);
    assert.deepEqual(edited.shapes[0], { ...original, x: 44, y: 45 });
    assert.deepEqual(edited.shapes[1], marked);
    assert.equal(edited.section_id, "first");
    assert.equal(edited.lockBackground, true);
    assert.equal(edited.background, "#253644");
    await canvas.getByText(/refine-midpoint/).waitFor();
    assert.equal(await beacon.getAttribute("transform"), "translate(440 253.125)");
    await proof("native-02-midpoint");
    const added = await stroke("add-midpoint", 18, { shapes: [{ ...other, id: "new" }] });
    assert.deepEqual(added.state.sketches[0].sketch.keyframes.find(f => f.frame === 18).shapes.map(s => s.id), ["beacon", "guide", "new"]);
    await stroke("second-section", 40, { updates: [{ id: other.id, changes: { y: 50 } }] });
    await canvas.getByText(/second-section/).waitFor();
    assert.equal(await svg.locator('[data-shape="beacon"]').count(), 0);
    await canvas.getByRole("button", { name: "停止作画" }).click();
    await canvas.getByText(/已停止作画/).waitFor();
    await assert.rejects(stroke("late", 40, { updates: [{ id: other.id, changes: { y: 55 } }] }), /没有正在作画/);
    assert.equal(await svg.getAttribute("data-qa"), "shared");
    await canvas.getByRole("button",{name:"插入元素",exact:true}).click();
    await canvas.getByRole("group", { name: "添加元素" }).getByRole("button", { name: "圆形", exact: true }).click();
    await canvas.getByRole("button", { name: "保存草图" }).click();
    await canvas.getByText("草图已保存", { exact: true }).waitFor();
    const manual = (await read()).state.sketches[0].sketch.keyframes.find(f => f.frame === 40);
    assert.equal(manual.shapes.length, 2);
    assert.equal(await svg.getAttribute("data-qa"), "shared");
    const finished = await runDrawing(project_id, spec, { base, delay: 160, progress: () => {} });
    await canvas.getByText(/作画完成/).first().waitFor();
    const project = await read();
    const demo = project.state.sketches.find(item => item.id === finished.sketchId);
    assert.equal(demo.live.count, 9);
    assert.deepEqual(demo.sketch.keyframes.map(item => item.frame), [0, 36, 72, 86, 108, 144]);
    assert.equal(demo.sketch.keyframes.find(item => item.frame === 86).shapes.length, 27);
    await svg.locator('[data-shape="signal-bar"]').waitFor();
    await proof("native-03-demo");
    console.log("导演台 Chromium 通过：中间帧继承、绑定与锁、空档与尾部、停止后同 SVG 人工保存、完整作画规格。");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  service.kill();
  await exit;
  await rm(temporary, { recursive: true, force: true });
}
