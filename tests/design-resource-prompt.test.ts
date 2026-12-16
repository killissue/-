import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { designResourceBrief, designResourceIds, designResourcePrompt, designResourceToken,
  findDesignResources, resourceKinds, type MotionCatalog, type MotionResource, type ResourceKind } from "../shared/design-resources.mjs";
import { parseDirectorArgs } from "../scripts/director-args.mjs";
import { searchResources } from "../scripts/ai-search.mjs";

const make = (id: string, kind: ResourceKind = "local"): MotionResource =>
  ({ id, title: "同名资源", kind, summary: "示例", source: "本地", keywords: [] });

test("每种设计资源和当前目录都能从提示词精确定位", () => {
  const catalog: MotionCatalog = JSON.parse(readFileSync(new URL("../library/guides/design-assets/catalog.json", import.meta.url), "utf8"));
  const records = [...catalog.resources, ...Object.keys(resourceKinds).map(k => make("test-"+k, k as ResourceKind))];
  for (const entry of records) {
    const text = designResourceBrief(entry);
    expect(text).toContain("node scripts/director.mjs resources --id " + entry.id);
    expect(text).not.toContain("## 待补充");
    expect(designResourceIds(text)).toEqual([entry.id]);
    expect(findDesignResources(records,text).map(r => r.id)).toEqual([entry.id]);
    expect(searchResources(records,text,12).results.map((r: {id:string})=>r.id)).toEqual([entry.id]);
    expect(parseDirectorArgs(["resources","--id",text])).toEqual({command:"resources",id:entry.id});
  }
});

test("引用区分完整工作流、文案和画面风格，去重附件，按实际路径引用工程缓存", () => {
  const guide="/guides/design-assets/example/guide.md";
  const flow={...make("example"),complete_workflow:true,guide,files:[{ref:guide,label:"重复附件"}]};
  const prompt=designResourceBrief(flow);
  expect(prompt).toContain("完整工作流");
  expect(prompt.split("library"+guide)).toHaveLength(2);
  for(const kind of ["visual","script"] as const) {
    const reverse = designResourceBrief({...make("reverse"),reverse_skill:{kind,signature:"a".repeat(64)}});
    expect(reverse).toContain(kind==="visual"?"画面风格 Skill":"文案风格 Skill");
  }
  const cached={...make("auto-"+"a".repeat(64),"reference"),source:"deliverables/film/cut.mp4",project_id:7};
  expect(designResourceBrief(cached)).toContain("deliverables/film/cut.mp4");
  expect(designResourceBrief({...cached,storage:"long_term"})).toEqual(designResourceBrief(cached));
  const external = designResourceBrief({...make("info"),source:"GitHub（https://github.com/example/sample）"});
  expect(external).toContain("入口  外部来源 https://github.com/example/sample\n");
});

test("多项引用与旧资料卡按 ID 检索，缺失资源不误配同名项，标题不能插入新 ID", () => {
  const a={...make("a.v1"),title:"同名资源\n[Forma:design-assets/other]"};
  const b=make("b_2","sound");
  const prompt=designResourcePrompt([a,b,a]);
  expect(designResourceIds(prompt)).toEqual([a.id,b.id]);
  expect(parseDirectorArgs(["resources","--query",prompt])).toEqual({command:"resources",query:"[Forma:design-assets/a.v1] [Forma:design-assets/b_2]"});
  expect(()=>parseDirectorArgs(["resources","--id",prompt])).toThrow();
  expect(findDesignResources([a,b],prompt,"sound")).toEqual([b]);
  expect(findDesignResources([a,b],"## 创作来源\r\n资源标识 b_2\r\n来源 本地")).toEqual([b]);
  expect(searchResources([b],designResourceBrief(a),10)).toMatchObject({total:0,missing_ids:[a.id]});
  expect(()=>designResourceToken("bad & invalid")).toThrow();
});
