import assert from "node:assert/strict";
import { test } from "node:test";
import { sketchDocumentSchema, type SketchDocument, type SketchKeyframe, type SketchShape } from "../shared/design-sketch";
import { sketchDrawingOperation, updateDrawing } from "../shared/draw-sketch";
import { sketchBlankBackground, sketchFrameAt } from "../shared/sketch-playback";
import type { DesignState } from "../shared/design-space";

const shape = (id: string, changes: Partial<SketchShape> = {}): SketchShape => ({
  id, kind: "rect", name: id, x: 10, y: 20, w: 12, h: 16, rotation: 0, fill: "#202020",
  stroke: "#404040", border: true, shadow: false, opacity: 100, text: "", note: "",
  locks: { position: false, color: false, order: false }, ...changes,
});
const frame = (id: string, at: number, shapes: SketchShape[], changes: Partial<SketchKeyframe> = {}): SketchKeyframe => ({
  id, frame: at, background: "#101010", lockBackground: false, note: "", shapes, ...changes,
});
const doc = (keyframes: SketchKeyframe[], sections?: SketchDocument["sections"]) =>
  sketchDocumentSchema.parse({ title: "连续动画复现", anchor: { kind: "frame", frame: 72 }, aspect: "wide", fps: 24, frames: 60, keyframes, sections });

function exercise(initial?: SketchDocument, begin: Record<string, unknown> = {}) {
  const state: DesignState = { schema_version: 1, segments: [], archived: [], aliases: {}, rules: [], relations: [], sketches: initial ? [{ id: "draft", revision: 1, sketch: initial }] : [] };
  let revision = 1;
  const apply = (step: Record<string, unknown>, actor: "ai" | "user" = "ai") => {
    const op = sketchDrawingOperation.parse({ kind: "sketch_draw", sketch_id: "draft", session_id: "session", step });
    updateDrawing(state, op, actor, revision + 1);
    revision++;
  };
  apply({ phase: "begin", ...(!initial && { title: "空白画布" }), ...begin });
  return {
    current: () => state.sketches![0]!,
    stroke: (at: number, fields: Record<string, unknown>) => apply({ phase: "stroke", step_id: "step-" + revision, label: "验证", frame: at, ...fields }),
    apply,
  };
}

const baseline = () => doc([
  frame("start", 0, [shape("probe", { references: { resources: [{ id: "guide", title: "构图手册" }], skills: ["motion"] }, locks: { position: false, color: false, order: true } }), shape("out")], { note: "源帧说明" }),
  frame("end", 24, [shape("probe", { x: 50, y: 38, w: 20, h: 26, rotation: 30, opacity: 60, fill: "#a0a0a0", stroke: "#808080" }), shape("in", { opacity: 80 })], { background: "#303030" }),
]);

test("中间帧局部修改继承播放姿态、背景、绑定、锁和绘制顺序", () => {
  const initial = baseline();
  const rendered = sketchFrameAt(initial, 12);
  assert.equal(rendered.shapes[0]!.x, 30);
  const run = exercise(initial);
  run.stroke(12, { updates: [{ id: "probe", changes: { y: 37 } }] });
  const saved = run.current().sketch;
  const middle = saved.keyframes[1]!;
  assert.deepEqual(middle.shapes, rendered.shapes.map(item => item.id === "probe" ? { ...item, y: 37 } : item));
  assert.equal(middle.background, "#202020");
  assert.equal(middle.note, "");
  assert.deepEqual(saved.keyframes.filter(item => item.frame !== 12), initial.keyframes);
  assert.deepEqual(saved.anchor, initial.anchor);
  assert.equal(sketchFrameAt(saved, 12).shapes[0]!.y, 37);
});

test("仅新增或改背景时仍承接当前画面，并拒绝用 shapes 替换可见元素", () => {
  const initial = baseline();
  const run = exercise(initial);
  const before = structuredClone(run.current());
  assert.throws(() => run.stroke(12, { shapes: [shape("probe")] }), /不能替换/);
  assert.deepEqual(run.current(), before);
  run.stroke(12, { shapes: [shape("glint")], background: "#334455" });
  assert.deepEqual(run.current().sketch.keyframes[1]!.shapes, [...sketchFrameAt(initial, 12).shapes, shape("glint")]);
  assert.equal(run.current().sketch.keyframes[1]!.background, "#334455");
  const backgroundOnly = exercise(initial);
  backgroundOnly.stroke(12, { background: "#334455" });
  assert.deepEqual(backgroundOnly.current().sketch.keyframes[1]!.shapes, sketchFrameAt(initial, 12).shapes);
});

test("位置、颜色、背景锁在插值帧都生效，非法写入不改变修订", () => {
  const initial = baseline();
  initial.keyframes[0]!.lockBackground = true;
  initial.keyframes[0]!.shapes[0]!.locks = { position: true, color: true, order: true };
  const run = exercise(initial);
  const before = structuredClone(run.current());
  for (const changes of [{ rotation: 10 }, { fill: "#ffaa11" }, { opacity: 81 }]) {
    assert.throws(() => run.stroke(12, { updates: [{ id: "probe", changes }] }), /锁定的属性/);
  }
  assert.throws(() => run.stroke(12, { background: "#123456" }), /锁定的背景/);
  assert.throws(() => run.stroke(12, { updates: [{ id: "missing", changes: { y: 20 } }] }), /不在当前帧/);
  assert.deepEqual(run.current(), before);
  run.stroke(12, { updates: [{ id: "probe", changes: { note: "保留造型" } }] });
  assert.equal(run.current().sketch.keyframes[1]!.lockBackground, true);
  assert.deepEqual(run.current().sketch.keyframes[1]!.shapes[0]!.locks, { position: true, color: true, order: true });
});

test("片段内使用自己的关键帧，片段端点允许编辑，空档和尾部拒绝写入", () => {
  const initial = doc([
    frame("a0", 0, [shape("probe")], { section_id: "a" }),
    frame("a1", 10, [shape("probe", { x: 30 })], { section_id: "a" }),
    frame("b0", 20, [shape("probe", { x: 62 }), shape("guide")], { section_id: "b" }),
    frame("b1", 30, [shape("probe", { x: 80 }), shape("guide")], { section_id: "b" }),
  ], [{ id: "a", start: 0, end: 10 }, { id: "b", start: 20, end: 40 }]);
  const run = exercise(initial);
  assert.equal(sketchFrameAt(initial, 15).background, sketchBlankBackground);
  const before = structuredClone(run.current());
  for (const at of [15, 40, 55]) assert.throws(() => run.stroke(at, { shapes: [shape("other")] }), /片段外/);
  assert.deepEqual(run.current(), before);
  run.stroke(10, { updates: [{ id: "probe", changes: { x: 40 } }] });
  const endpoint = run.current().sketch.keyframes.find(item => item.frame === 10)!;
  assert.equal(endpoint.section_id, "a");
  assert.equal(endpoint.shapes[0]!.x, 40);
  assert.equal(sketchFrameAt(run.current().sketch, 10).shapes.length, 0);
  run.stroke(25, { shapes: [shape("new")] });
  const middle = run.current().sketch.keyframes.find(item => item.frame === 25)!;
  assert.equal(middle.section_id, "b");
  assert.equal(middle.shapes[0]!.x, 71);
  assert.deepEqual(middle.shapes.map(item => item.id), ["probe", "guide", "new"]);
  run.stroke(35, { updates: [{ id: "probe", changes: { y: 22 } }] });
  assert.equal(run.current().sketch.keyframes.find(item => item.frame === 35)!.shapes[0]!.x, 80);
  assert.deepEqual(run.current().sketch.sections, initial.sections);
});

test("占位零帧与相邻片段边界各走自身规则", () => {
  const empty = exercise(doc([frame("placeholder", 0, [])], []));
  assert.throws(() => empty.stroke(0, { background: "#334455" }), /片段外/);
  const joined = exercise(doc([
    frame("left", 0, [shape("left")], { section_id: "a" }),
    frame("right", 20, [shape("right")], { section_id: "b" }),
  ], [{ id: "a", start: 0, end: 20 }, { id: "b", start: 20, end: 40 }]));
  assert.throws(() => joined.stroke(20, { updates: [{ id: "left", changes: { y: 22 } }] }), /不在当前帧/);
  joined.stroke(20, { updates: [{ id: "right", changes: { y: 22 } }] });
  assert.equal(joined.current().sketch.keyframes[1]!.section_id, "b");
});

test("新增中间关键帧的 ID 不与旧草图的合法自定义 ID 冲突", () => {
  const initial = baseline();
  initial.keyframes[0]!.id = "frame-12";
  const run = exercise(initial);
  run.stroke(12, { background: "#334455" });
  assert.equal(run.current().sketch.keyframes[0]!.id, "frame-12");
  assert.notEqual(run.current().sketch.keyframes[1]!.id, "frame-12");
});

test("精确帧保留说明，人工停止后本批次拒绝迟到笔画", () => {
  const run = exercise(baseline());
  run.stroke(0, { updates: [{ id: "probe", changes: { y: 24 } }] });
  assert.equal(run.current().sketch.keyframes[0]!.note, "源帧说明");
  run.apply({ phase: "stop" }, "user");
  const snapshot = structuredClone(run.current());
  assert.throws(() => run.stroke(12, { background: "#334455" }), /没有正在作画/);
  assert.deepEqual(run.current(), snapshot);
});

test("AI 的关系笔画在同一帧同时保证前叶挡人物、人物挡远叶", () => {
  const initial=doc([frame("start",0,[shape("near"),shape("boy"),shape("far")])]);
  const run=exercise(initial);
  run.stroke(0,{layer_relations:[{front:"near",behind:"boy"},{front:"boy",behind:"far"}]});
  const saved=run.current().sketch;
  assert.deepEqual(sketchFrameAt(saved,0).shapes.map(x=>x.id),["far","boy","near"]);
  assert.deepEqual(sketchFrameAt(saved,15).shapes.map(x=>x.id),["far","boy","near"]);
  assert.equal(saved.keyframes[0]!.layer_relations?.length,2);
  assert.deepEqual(run.current().live?.changed,["near","boy","far"]);
  assert.equal(sketchDocumentSchema.safeParse({...saved,keyframes:[{...saved.keyframes[0],shapes:[...saved.keyframes[0]!.shapes].reverse()}]}).success,false);
});

test("调换一对关系只从指定帧生效；留存其他关系与已有关键帧", () => {
  const run=exercise(doc([frame("start",0,[shape("far"),shape("boy"),shape("near")])]));
  run.stroke(0,{layer_relations:[{front:"near",behind:"boy"},{front:"boy",behind:"far"}]});
  run.stroke(12,{layer_relations:[{front:"boy",behind:"near",note:"绕到叶前"}]});
  assert.deepEqual(sketchFrameAt(run.current().sketch,11).shapes.map(x=>x.id),["far","boy","near"]);
  const next=sketchFrameAt(run.current().sketch,12);
  assert.equal(next.shapes.at(-1)?.id,"boy");
  assert.equal(next.layer_relations?.length,2);
  run.stroke(16,{layer_relations:[]});
  assert.equal(sketchFrameAt(run.current().sketch,16).layer_relations,undefined);
});

test("无效对象、环和叠放锁拒绝写入且不遗留部分修改", () => {
  const run=exercise(doc([frame("start",0,[shape("far"),shape("boy"),shape("near")])]));
  const before=structuredClone(run.current());
  for(const layer_relations of [
    [{front:"absent",behind:"near"}],
    [{front:"boy",behind:"boy"}],
    [{front:"near",behind:"boy"},{front:"boy",behind:"far"},{front:"far",behind:"near"}],
  ]) {
    assert.throws(()=>run.stroke(0,{layer_relations}));
    assert.deepEqual(run.current(),before);
  }
  const locked=exercise(baseline());
  const snapshot=structuredClone(locked.current());
  assert.throws(()=>locked.stroke(0,{layer_relations:[{front:"probe",behind:"out"}]}),/锁定/);
  assert.deepEqual(locked.current(),snapshot);
});
