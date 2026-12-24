import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { searchCapabilities, searchDirector, searchResources } from "../scripts/ai-search.mjs";
import { parseDirectorArgs } from "../scripts/director-args.mjs";
import { searchLessonResources, type LessonResource } from "../shared/lesson-search";

const root = resolve(import.meta.dir, "..");
const artifact = (id: string, title: string, keywords: string[] = [], summary = "") => ({ id, title, keywords, summary, kind: "recipe", source: "来源项目" });
const lessons = (id: number, rule: string): LessonResource => ({ id, rule, status: "verified", triggers: [], why: "", check_text: "", fail_reason: "", source_project: "", updated_at: "2026-12-01T00:00:00.000Z" });
const capability = { id: 14, slug: "vork", name: "Vork 渲染", kind: "3d-rendering", status: "wired", description: "瀑布渲染",
  triggers: ["瀑布"], checks: [], inputs: "GLB", outputs: "MP4", repo_url: "https://github.com/voyager-so/vork" };

test("resource search ranks coverage and exact identifiers and quotes the matched source", () => {
  const records = [artifact("noise", "配色 detail fail", ["下拉"], "无关"),
    artifact("relevant", "小手下拉 · 画布褶皱", ["下拉刷新", "画布"]),
    artifact("alpha", "Vork 材质"), artifact("vork", "正式制作引擎")];
  const search = searchResources(records, "小手怎么下拉让画布起褶皱", 1);
  expect(search).toMatchObject({ results: [{ id: "relevant", evidence: { field: "title", quote: "小手下拉 · 画布褶皱" },
    source: "来源项目", read_more: { argv: ["resources", "--id", "relevant"] } }] });
  expect(searchResources(records, "VORK", 1).results[0]?.id).toBe("vork");
  expect(searchResources(records, "AI", 4).total).toBe(0);
  expect(searchResources([...records].reverse(), "小手怎么下拉让画布起褶皱", 4)).toEqual(searchResources(records, "小手怎么下拉让画布起褶皱", 4));
  const coverage = [lessons(1,"字幕缓存"), { ...lessons(3,"字幕"), why:"字幕", check_text:"字幕", triggers:["字幕"] }];
  expect(searchLessonResources(coverage, { query: "字幕 缓存" }).lessons.map(item => item.id)).toEqual([1,3]);
  expect(searchCapabilities([capability], "Vork 瀑布", 1).results[0]).toMatchObject({ id:"vork", status:"wired", evidence:{field:"id",quote:"vork"} });
});

test("cross-source summaries keep read pointers, report source failures, and respect scope", async () => {
  const calls: string[] = [];
  const loaders = {
    lessons: async (query: string, limit: number) => { calls.push("lessons"); return searchLessonResources([lessons(3,"瀑布 镜头")], {query,limit}); },
    resources: async () => { calls.push("resources"); throw Error("目录读取失败"); },
    capabilities: async () => { calls.push("capabilities"); return [capability]; },
    skills: async () => { calls.push("skills"); return [{
      id: "skills/diorama", name: "瀑布分层 Skill", system_id: "test", status: "verified", version: "1.0.0",
      ref: "library/design-systems/test/unit.json", triggers: ["瀑布"], tags: [],
    }]; },
  };
  const data = await searchDirector({ query: "瀑布", scope: "all", limit: 1 }, loaders);
  expect(data).toMatchObject({ sections: { lessons: { total:1,results:[{id:3,status:"verified",read_more:{argv:["lessons","--id","3"]}}] },
    resources:{error:"目录读取失败"},capabilities:{total:1,results:[{id:"vork"}]},
    skills:{total:1,results:[{id:"skills/diorama",status:"verified"}]} } });
  calls.length = 0;
  await searchDirector({query:"Vork",scope:"capabilities",limit:1},loaders);
  expect(calls).toEqual(["capabilities"]);
  await expect(searchDirector({query:"瀑布",scope:"resources",limit:1},loaders)).rejects.toThrow("检索来源不可用");
  for (const argv of [["search"],["search","--query","  "],["search","--query","瀑布","--limit","9"],
    ["search","--scope","resources","--id","foo"],["search","--query","a","--query","b"],["search","--scope","write","--query","foo"]]) expect(() => parseDirectorArgs(argv)).toThrow();
  expect(parseDirectorArgs(["search","--scope","capabilities","--id","14"])).toEqual({command:"search",scope:"capabilities",id:14});
});

test("AI CLI uses the existing read paths and can execute the returned exact lookup", async () => {
  const requests: string[] = [];
  const server = Bun.serve({ hostname:"127.0.0.1", port: 0, async fetch(req) {
    if (req.method === "GET") {
      requests.push(new URL(req.url).pathname);
      return Response.json({ resources: [artifact("vork-waterfall","Vork 瀑布场景",["瀑布"])] });
    }
    const input = await req.json() as {action:string;args:{query?:string;limit?:number}};
    requests.push(input.action);
    if (input.action === "getLibraryFavorites") return Response.json({ok:true,data:{resource_ids:[],capability_ids:[],picker_stats:{guide:{},palette:{}}}});
    if (input.action === "listProjects") return Response.json({ok:true,data:{projects:[{id:7,name:"瀑布",goal:"水流"}]}});
    if (input.action === "listGuides") return Response.json({ok:true,data:{guides:[{id:"scene/flow",title:"瀑布",category:"水流"}]}});
    if (input.action === "searchLessons") return Response.json({ok:true,data:searchLessonResources([lessons(1,"Vork 瀑布")],{query:input.args.query ?? "",limit:input.args.limit})});
    if (input.action === "listCapabilities") return Response.json({ok:true,data:{capabilities:[capability]}});
    if (input.action === "listDesignUnits") return Response.json({ok:true,data:{total:1,units:[{
      id:"skills/diorama", kind:"skill", name:"瀑布分层 Skill", system_id:"test", status:"verified", version:"1.0.0",
      ref:"library/design-systems/test/unit.json", triggers:["瀑布"], tags:[],
    }]}});
    if (input.action === "getDesignUnit") return Response.json({ok:true,data:{unit:{id:"skills/diorama",...input.args}}});
    return Response.json({ok:false,error:"unexpected action"},{status:400});
  } });
  async function cli(args: string[]) {
    const child = Bun.spawn(["node", resolve(root,"scripts/director.mjs"), ...args], { cwd:root, env:{...process.env,DIRECTOR_URL:server.url.href}, stdout:"pipe", stderr:"pipe" });
    const [body,error,exit] = await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
    expect({exit,error}).toEqual({exit:0,error:""});
    return JSON.parse(body);
  }
  try {
    const found = await cli(["search","--query","Vork 瀑布","--limit","1"]);
    expect([...requests].sort()).toEqual(["/guides/design-assets/catalog.json","getLibraryFavorites","listCapabilities","listDesignUnits","listGuides","listProjects","searchLessons"]);
    const resource = found.sections.resources.results[0];
    expect((await cli(resource.read_more.argv)).resource.id).toBe(resource.id);
    expect((await cli(found.sections.capabilities.results[0].read_more.argv)).capability.slug).toBe("vork");
    expect((await cli(found.sections.skills.results[0].read_more.argv)).unit.id).toBe("skills/diorama");
  } finally { server.stop(true); }
});
