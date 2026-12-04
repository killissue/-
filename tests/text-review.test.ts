import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { normalizeScript, type ParagraphMark, type TextNote } from "../shared/text-review";
import { scriptParagraphs } from "../shared/script-paragraphs";
import { diffScriptParagraphs } from "../shared/script-paragraph-changes";
import { diffServerScriptParagraphs } from "../server/src/script-paragraph-diff";
import type { DesignOperation, DesignView } from "../shared/design-space";

test("paragraph marks follow saved versions and exact design adoption", async () => {
  const root = resolve(import.meta.dir, "..");
  const app = await createApplication(root, mkdtempSync(resolve(root, "work/script-marks-")), false);
  const call = async <T>(action: string, args: Record<string, unknown>) => (await app.call(action, args)).data as T;
  try {
    const previous = "  青蛙轻轻落到第三片荷叶，水面沿叶缘泛起一圈浅浅的波纹。";
    const rewrite = "  青蛙轻轻落到第三片荷叶，水面沿叶缘泛开一圈淡淡的墨晕。";
    const kept = "镜头保持原来的高度。";
    const added = "远处的鸟飞过枯树。";
    const v1 = [previous, kept].join("\r\n\r\n");
    const v2 = [kept, rewrite, added].join("\r\n\r\n");
    const { id: project_id } = await call<{ id: number }>("createProject", { name: "段落状态", goal: "", script: v1 });
    const review = () => call<{ version: { id: number; number: number }; paragraph_marks: ParagraphMark[] }>("getProjectTextReview", { project_id });
    const apply = (expected_revision: number, operation: DesignOperation) =>
      call<DesignView>("applyDesignSpace", { project_id, expected_revision, operation });
    const first = await review();
    expect(first.paragraph_marks.map(item => item.mark)).toEqual(["+!", "+!"]);
    const initial = await apply(0, { kind: "initialize", from: "script" });
    expect((await review()).paragraph_marks.map(item => item.mark)).toEqual(["+=", "+="]);
    await call("saveVersion", { project_id, expected_version_id: first.version.id, script: v2, change_reason: "改写和增补" });
    const second = await review();
    const [changed, newParagraph] = second.paragraph_marks;
    expect(second.paragraph_marks.map(item => item.mark)).toEqual(["~!", "+!"]);
    expect(changed?.source).toEqual({ version: 1, start: 0, end: previous.length });
    expect(normalizeScript(v2).slice(changed!.start, changed!.end)).toEqual(rewrite);
    expect(normalizeScript(v2).slice(newParagraph!.start, newParagraph!.end)).toEqual(added);
    expect(newParagraph?.source).toBeNull();
    const segment_id=initial.state.segments[0]!.id;
    const comparison = await call<{ paragraph: { start: number; can_adopt: boolean } }>("getDesignScriptComparison", { project_id, segment_id });
    expect(comparison.paragraph).toMatchObject({ start: v2.indexOf(rewrite), can_adopt: true });
    const adopted = await apply(initial.revision, { kind: "adopt_script_paragraph", segment_id, version: 2, start: comparison.paragraph.start });
    expect((await review()).paragraph_marks.map(item => item.mark)).toEqual(["~=", "+!"]);
    const appended = await apply(adopted.revision, { kind: "adopt_script_paragraph", version: 2, start: v2.indexOf(added) });
    expect((await review()).paragraph_marks.map(item => item.mark)).toEqual(["~=", "+="]);
    await expect(apply(appended.revision, { kind: "adopt_script_paragraph", version: 2, start: v2.indexOf(added) })).rejects.toThrow("已采用");
    await apply(appended.revision, { kind: "archive", segment_id: appended.state.segments.at(-1)!.id });
    expect((await review()).paragraph_marks.map(item => item.mark)).toEqual(["~=", "+!"]);
    await call("saveVersion", { project_id, expected_version_id: second.version.id, script: [added, rewrite, kept].join("\r\r"), change_reason: "只重排" });
    expect((await review()).paragraph_marks).toEqual([]);
  } finally { app.raw.close(); }
});

test("equally plausible rewrites stay unpaired in either reading order", () => {
  const lead = "镜头先对准玻璃杯里的透明冰块，然后沿着杯沿缓慢向前移动";
  const previous = scriptParagraphs(lead + "。");
  for (const endings of [["到窗边。", "到桌边。"], ["到桌边。", "到窗边。"]]) {
    const current = scriptParagraphs(endings.map(ending => lead + ending).join("\n\n"));
    expect(diffScriptParagraphs(previous, current).map(({ change, source }) => [change, source])).toEqual([["+", null], ["+", null]]);
  }
});

test("Rust paragraph matching preserves rewrites, ambiguities and source ranges in a long script", () => {
  const story = Array.from({ length: 84 }, (_, index) => {
    const first = 0x4e00 + index * 40;
    return String.fromCodePoint(...Array.from({ length: 32 }, (_, offset) => first + offset)) + "🎬";
  });
  const ambiguous = "镜头先对准玻璃杯里的透明冰块，然后沿着杯沿缓慢向前移动";
  const duplicate = "重复出现的标题。";
  const previous = scriptParagraphs([...story, ambiguous + "。", duplicate, duplicate, "保留原文。", "甲"].join("\n\n"));
  const rewrites = story.map(text => text + "再补一行。").reverse();
  const current = scriptParagraphs(["保留原文。", ...rewrites, ambiguous + "到窗边。", ambiguous + "到桌边。",
    duplicate, "新增旁白。", "乙"].join("\n\n"));
  const actual = diffServerScriptParagraphs(previous, current);
  expect(actual).toEqual(diffScriptParagraphs(previous, current));
  expect(actual.map(({ change }) => change)).toEqual([null, ...story.map(() => "~" as const), "+", "+", null, "+", "+"]);
  const { start, end } = previous[story.length - 1]!;
  expect(actual[1]?.source).toEqual({ start, end });
});

test("text ranges follow immutable project versions, preserve ambiguous citations and survive backup", async () => {
  const root = resolve(import.meta.dir, "..");
  const app = await createApplication(root, mkdtempSync(resolve(root,"work/text-review-")), false);
  const call = async <T>(action: string, args: Record<string,unknown>) => (await app.call(action,args)).data as T;
  try {
    const sentence = "从海边出发，寻找灯塔，再返回港口。";
    const quote = "寻找灯塔";
    const {id: project_id} = await call<{id:number}>("createProject",{name:"文字批注测试", goal:"校验定稿", script:`开篇\r\n${sentence}`});
    const head = async () => (await call<{versions:{id:number;script:string;version_no:number}[]}>("getProject",{id:project_id})).versions[0]!;
    const annotations = async () => (await call<{notes:TextNote[]}>("getProjectTextReview",{project_id})).notes;
    const version = await head();
    const firstText = version.script.replaceAll("\r\n", "\n");
    const range = (version_id:number, script:string, quote:string) => ({version_id,start:script.indexOf(quote),end:script.indexOf(quote)+quote.length});
    const {id:note_id} = await call<{id:number}>("createTextReviewNote",{project_id,range:range(version.id,firstText,quote),text:"增强寻找的动机"});
    expect((await annotations())[0]?.location.status).toBe("anchored");
    const save = (script:string, expected_version_id:number) =>
      call("saveVersion",{project_id,script,expected_version_id,change_reason:"完善动作"});
    const shifted = `新标题\n${firstText}\n另处提及寻找灯塔`;
    await save(shifted,version.id);
    expect((await annotations())[0]?.location).toEqual({status:"relocated",start:shifted.indexOf(quote),end:shifted.indexOf(quote)+quote.length});
    await expect(save("过期窗口的文案",version.id)).rejects.toThrow("文案已有新版");
    await expect(call("createTextReviewNote",{project_id,range:range(version.id,firstText,quote),text:"旧版选区"})).rejects.toThrow("正文已有新版");

    const duplicate = `${"字".repeat(40)}${sentence}${"字".repeat(40)}`;
    await save(`${duplicate}\n${duplicate}`,(await head()).id);
    expect((await annotations())[0]?.location.status).toBe("orphaned");
    await save("穿过雾中的桥。", (await head()).id);
    const next = await head();
    const update = (expected_revision:number, operation:Record<string,unknown>) =>
      call("updateTextReviewNote",{project_id,note_id,expected_revision,operation});
    await update(1,{kind:"reattach",range:range(next.id,next.script,"雾中的桥")});
    await expect(update(1,{kind:"set_resolved",resolved:true})).rejects.toThrow("批注已有新版");
    await update(2,{kind:"reply",body:"将下一场的标记设在桥面",author:"Codex"});
    await update(3,{kind:"set_resolved",resolved:true});
    const notes = await annotations();
    expect(notes[0]?.original.quote).toBe(quote);
    expect(notes[0]?.anchor.quote).toBe("雾中的桥");
    expect(notes[0]?.resolved).toBe(true);
    const exported = await call<{json:string}>("exportAll",{include_logs:false});
    await call("importAll",exported);
    expect(await annotations()).toEqual(notes);
    await call("restoreVersion",{project_id,version_id:version.id,expected_version_id:next.id});
    expect((await head()).script).toBe(version.script);
    expect((await head()).version_no).toBe(5);
    expect((await annotations())[0]?.location.status).toBe("orphaned");
    await call("deleteProject",{id:project_id});
    expect(await annotations()).toEqual([]);
  } finally { app.raw.close(); }
});

test("selected text stores reference names and saves draft links atomically with the new version", async () => {
  const root = resolve(import.meta.dir, "..");
  const app = await createApplication(root, mkdtempSync(resolve(root, "work/text-review-")), false);
  const call = async <T>(action: string, args: Record<string, unknown>) => (await app.call(action, args)).data as T;
  try {
    const { id: project_id } = await call<{ id: number }>("createProject", { name: "选段关联", goal: "", script: "测试正文" });
    await call("upsertCapability", { slug: "test-text-skill", name: "文案节奏", kind: "skill", status: "registered-manual",
      description: "", version: "", repo_url: "", license: "", attribution: "", interfaces: [], inputs: "", outputs: "",
      checks: [], triggers: [], notes: "" });
    const notes = async () => (await call<{ notes: TextNote[] }>("getProjectTextReview", { project_id })).notes;
    const versions = async () => (await call<{ versions: { id: number; script: string }[] }>("getProject", { id: project_id })).versions;
    const current = (await versions())[0]!;
    const references = { skill_slugs: ["test-text-skill", "test-text-skill"], design_resource_ids: ["public-sign-figure"] };
    const { id: first } = await call<{ id: number }>("createTextReviewNote", {
      project_id, range: { version_id: current.id, start: 0, end: 2 }, references,
    });
    expect((await notes())[0]).toMatchObject({ id: first, text: "", original: { quote: "测试" },
      references: { skills: [{ slug: "test-text-skill", name: "文案节奏" }], design_resources: [{ id: "public-sign-figure" }] } });
    expect(await versions()).toHaveLength(1);

    const draft = { project_id, expected_version_id: current.id, script: "测试正文，再看灯塔", change_reason: "关联新选段" };
    const start = draft.script.indexOf("灯塔");
    await expect(call("saveVersion", { ...draft, selection_references: {
      start, end: draft.script.length + 1, references,
    } })).rejects.toThrow("请选择正文中有效的文字范围");
    await expect(call("saveVersion", { ...draft, selection_references: {
      start, end: start + 2, references: { skill_slugs: ["not-registered"] },
    } })).rejects.toThrow("不存在或分类有变");
    expect(await versions()).toHaveLength(1);
    expect(await notes()).toHaveLength(1);

    await call("saveVersion", { ...draft, selection_references: { start, end: start + 2, references } });
    const [linked, previous] = await notes();
    expect(linked).toMatchObject({ original: { quote: "灯塔", version_no: 2 }, references: { design_resources: [{ id: "public-sign-figure" }] } });
    expect(previous?.id).toBe(first);
    expect(await versions()).toHaveLength(2);

    const exported = await call<{ json: string }>("exportAll", { include_logs: false });
    await call("importAll", exported);
    expect((await notes())[0]).toEqual(linked);
    await call("updateTextReviewNote", { project_id, note_id: first, expected_revision: 1, operation: {
      kind: "set_references", references: {},
    } });
    expect((await notes()).map(note => note.id)).toEqual([linked!.id]);
  } finally { app.raw.close(); }
});
