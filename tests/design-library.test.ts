import { installReverseSkill } from "../runtime/reverse-skill-install";
import { buildReverseSkill, reverseSkillDigest, type ReversePacket } from "../shared/reverse-package";
import { focusGuidance } from "../server/src/actions/lib/guidance";
import { isProjectCache } from "../shared/design-resources.mjs";
import { catalogUnits } from "../server/src/design-catalogs";
import { resolveAnnotationResources } from "../server/src/actions/design-library";
import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { readMergedDesignCatalog } from "../runtime/catalog-state";

type Entry = Record<string, unknown> & { id: string; title?: string; poster?: string; archive?: string };
const root = resolve(import.meta.dir, "..");
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0p8AAAAASUVORK5CYII=";
let app: Awaited<ReturnType<typeof createApplication>>;
let lib = "";
let dataDir = "";
const put = (path: string, content: string | Buffer) => { mkdirSync(dirname(resolve(lib, path)), { recursive: true }); writeFileSync(resolve(lib, path), content); };
const catalog = (name: "design-assets" | "openmotion") => (name === "design-assets"
  ? readMergedDesignCatalog<Entry>(lib, dataDir).data
  : JSON.parse(readFileSync(resolve(lib, `guides/${name}/catalog.json`), "utf8"))) as { commit?: string; resources: Entry[] };
const entry = (name: "design-assets" | "openmotion", id: string) => catalog(name).resources.find(item => item.id === id)!;
const file = (url: string) => resolve(lib, url.slice(1));

beforeAll(async () => {
  lib = testDir("design-library");
  put("design-systems/registry.json",JSON.stringify({schema:"director-design-system-index/v1",systems:[]}));
  const core=JSON.parse(readFileSync(resolve(root,"library/design-systems/core/system.json"),"utf8"));
  put("design-systems/core/system.json",JSON.stringify({...core,units:[],catalogs:["design-assets"]}));
  put("guides/design-assets/catalog.json", JSON.stringify({ resources: [
    { id: "figure", kind: "character", origin: "local-design", title: "小人", summary: "基础人物", keywords: ["人物"], source: "用户提供", poster: "/guides/design-assets/figure/preview.png" },
  ] }, null, 2) + "\n");
  put("guides/design-assets/figure/preview.png", Buffer.from(png, "base64"));
  put("guides/openmotion/catalog.json", JSON.stringify({ commit: "abc1234", resources: [
    { id: "alpha", kind: "reference", title: "Alpha", summary: "A", keywords: [], source: "https://example.com/a", poster: "/guides/openmotion/posters/shared.jpg" },
    { id: "beta", kind: "reference", title: "Beta", summary: "B", keywords: [], source: "https://example.com/b", poster: "/guides/openmotion/posters/shared.jpg" },
    { id: "gamma", kind: "recipe", title: "Gamma", summary: "C", keywords: [], source: "https://example.com/c", poster: "/guides/openmotion/posters/own.jpg" },
  ] }) + "\n");
  put("guides/openmotion/posters/shared.jpg", "shared");
  put("guides/openmotion/posters/own.jpg", "own");
  dataDir = testDir("design-library-data");
  app = await createApplication(root, dataDir, false, { libraryDir: lib });
});
afterAll(() => { app.reader.raw.close(); app.raw.close(); });

const base = { source: "用户提供", kind: "design", title: "陶瓷按钮", summary: "按压反馈组件", keywords: ["按钮", "按钮", "交互"] };

test("local design resources can be created with uploaded files, edited with an up-to-date copy and have replaced files cleaned up", async () => {
  const archive = Buffer.from("zip-bytes");
  const created = (await app.call("saveDesignResource", { catalog: "design-assets", id: "ceramic-button", expected: null, entry: {...base,complete_workflow:true},
    files: [{ role: "poster", name: "C:\\fakepath\\Preview Image.PNG", data_base64: png }, { role: "archive", name: "../../source.zip", data_base64: archive.toString("base64") },
      { role: "file", name: "notes.md", label: "说明", data_base64: Buffer.from("# 说明").toString("base64") }] })).data as { entry: Entry };
  expect(created.entry).toMatchObject({ id: "ceramic-button", origin: "local-design", source: "用户提供", keywords: ["按钮", "交互"],
    poster: "/guides/design-assets/ceramic-button/Preview-Image.png", archive: "/guides/design-assets/ceramic-button/source.zip",
    archiveSha256: createHash("sha256").update(archive).digest("hex"), files: [{ label: "说明", ref: "/guides/design-assets/ceramic-button/notes.md" }] });
  for (const url of ["/guides/design-assets/ceramic-button/Preview-Image.png", "/guides/design-assets/ceramic-button/source.zip"]) expect(existsSync(file(url))).toBe(true);
  expect(readFileSync(resolve(lib, "guides/design-assets/catalog.json"), "utf8").startsWith("{\n  ")).toBe(true);

  await expect(app.call("saveDesignResource", { catalog: "design-assets", id: "ceramic-button", expected: null, entry: base })).rejects.toThrow("已被本地设计资料使用");
  await expect(app.call("saveDesignResource", { catalog: "openmotion", id: "new-one", expected: null, entry: base })).rejects.toThrow("参数校验拒绝");
  await expect(app.call("saveDesignResource", { catalog: "design-assets", id: "bad-file", expected: null, entry: base,
    files: [{ role: "file", name: "run.exe", data_base64: "AA==" }] })).rejects.toThrow("不支持的文件类型");
  await expect(app.call("saveDesignResource", { catalog: "design-assets", id: "../escape", expected: null, entry: base })).rejects.toThrow("参数校验拒绝");

  const current = entry("design-assets", "ceramic-button");
  await expect(app.call("saveDesignResource", { catalog: "design-assets", id: "ceramic-button", expected: { ...current, title: "旧标题" }, entry: base })).rejects.toThrow("已被修改");
  const updated = (await app.call("saveDesignResource", { catalog: "design-assets", id: "ceramic-button", expected: current,
    entry: { ...base, title: "陶瓷按钮 v2", note: "仅用于交互演示" }, files: [{ role: "poster", name: "cover.webp", data_base64: png }] })).data as { entry: Entry; removed_files: string[] };
  expect(updated.entry).toMatchObject({ title: "陶瓷按钮 v2", note: "仅用于交互演示", poster: "/guides/design-assets/ceramic-button/cover.webp" });
  expect(updated.removed_files).toEqual(["/guides/design-assets/ceramic-button/Preview-Image.png"]);
  expect(existsSync(file("/guides/design-assets/ceramic-button/Preview-Image.png"))).toBe(false);
  expect(updated.entry["complete_workflow"]).toBe(true);
  expect(updated.entry["archive"]).toBe("/guides/design-assets/ceramic-button/source.zip");
});

test("retired catalog cannot be edited or deleted even when an old catalog is on disk", async () => {
  const alpha = entry("openmotion", "alpha");
  const before = readFileSync(resolve(lib, "guides/openmotion/catalog.json"), "utf8");
  await expect(app.call("saveDesignResource", { catalog: "openmotion", id: "alpha", expected: alpha, entry: base })).rejects.toThrow("参数校验拒绝");
  await expect(app.call("deleteDesignResource", { catalog: "openmotion", id: "alpha", expected: alpha })).rejects.toThrow("参数校验拒绝");
  expect(readFileSync(resolve(lib, "guides/openmotion/catalog.json"), "utf8")).toBe(before);
  expect(existsSync(file("/guides/openmotion/posters/shared.jpg"))).toBe(true);
});

test("deleting a local resource can keep or remove its files and every change is logged", async () => {
  const keep = (await app.call("deleteDesignResource", { catalog: "design-assets", id: "figure", expected: entry("design-assets", "figure"), delete_files: false })).data as { removed_files: string[] };
  expect(keep.removed_files).toEqual([]);
  expect(existsSync(resolve(lib, "guides/design-assets/figure/preview.png"))).toBe(true);
  const removed = (await app.call("deleteDesignResource", { catalog: "design-assets", id: "ceramic-button", expected: entry("design-assets", "ceramic-button") })).data as { removed_files: string[] };
  expect(removed.removed_files).toContain("/guides/design-assets/ceramic-button/");
  expect(existsSync(resolve(lib, "guides/design-assets/ceramic-button"))).toBe(false);
  expect(catalog("design-assets").resources).toEqual([]);
  const logs = app.raw.query("SELECT action, result FROM op_logs WHERE module = 'library' ORDER BY id").all() as { action: string; result: string }[];
  expect(logs.filter(log => log.result === "success").map(log => log.action)).toEqual(["新增设计资料", "编辑设计资料", "删除设计资料", "删除设计资料"]);
  expect(logs.some(log => log.result === "rejected")).toBe(true);
});

test("sound packs use the ordinary local catalog and accept playable attachments", async () => {
  const rhythm={catalog:"design-assets",id:"sound-fixture",expected:null,entry:{...base,kind:"sound",title:"落点音效"}};
  await expect(app.call("saveDesignResource",rhythm)).rejects.toThrow("至少需要一个可试听");
  const bytes=Buffer.alloc(46);
  bytes.write("RIFF",0); bytes.writeUInt32LE(38,4); bytes.write("WAVE",8); bytes.write("fmt ",12);
  bytes.writeUInt32LE(16,16); bytes.writeUInt16LE(1,20); bytes.writeUInt16LE(1,22);
  bytes.writeUInt32LE(8000,24); bytes.writeUInt32LE(8000,28); bytes.writeUInt16LE(1,32); bytes.writeUInt16LE(8,34);
  bytes.write("data",36); bytes.writeUInt32LE(2,40); bytes[44]=128; bytes[45]=128;
  expect(bytes.toString("utf8",0,4)).toBe("RIFF");
  const saved=(await app.call("saveDesignResource",{...rhythm,files:[{role:"file",name:"tap.wav",label:"轻触",data_base64:bytes.toString("base64")}]})).data as {entry:Entry};
  const ref="/guides/design-assets/sound-fixture/tap.wav";
  expect(saved.entry).toMatchObject({kind:"sound",files:[{ref,label:"轻触"}]});
  expect(readFileSync(file(ref))).toEqual(bytes);
  expect(entry("design-assets","sound-fixture")).toMatchObject({title:"落点音效"});
});

test("cleanup keeps shared references, unmanaged files, and files the deleted item does not own", async () => {
  const owner = "/guides/design-assets/ownership";
  const shared = owner + "/nested/shared cue.wav";
  const own = owner + "/nested/only/own.png";
  const managed = owner + "/poster.png";
  const unmanaged = owner + "/generator.py";
  const other = "/guides/design-assets/another-pack/borrowed.png";
  for (const url of [shared, own, managed, unmanaged, other]) put(url.slice(1), url);

  const local = catalog("design-assets");
  const target = { id: "ownership", ...base, poster: managed, files: [shared, own, other].map(ref => ({ ref })) };
  local.resources.push(target, { id: "borrower", ...base, files: [{ ref: owner + "/nested/shared%20cue.wav?preview=1" }] });
  local.resources.push({ id: "local-borrower", ...base, guide: managed + "#sample" });
  put("guides/design-assets/catalog.json", JSON.stringify(local));

  const updated = (await app.call("saveDesignResource", { catalog: "design-assets", id: target.id, expected: target,
    entry: base, files: [{ role: "poster", name: "new.png", data_base64: png }] })).data as {entry: Entry; removed_files: string[]};
  expect(updated.removed_files).toEqual([]);
  expect(readFileSync(file(managed), "utf8")).toBe(managed);

  const removed = (await app.call("deleteDesignResource", { catalog: "design-assets", id: target.id, expected: updated.entry })).data as { removed_files: string[] };
  expect(removed.removed_files).toEqual([owner + "/new.png", own]);
  for (const url of [shared, managed, unmanaged, other]) expect(readFileSync(file(url), "utf8")).toBe(url);
  expect(existsSync(dirname(file(own)))).toBe(false);
  expect(entry("design-assets", target.id)).toBeUndefined();
  expect(entry("design-assets", "borrower")).toBeDefined();
});

test("a stale unreadable external file is not read by the local delete flow", async () => {
  const upstream = catalog("openmotion");
  const ref = "/guides/design-assets/unreadable-catalog/own.png";
  const target = {id: "unreadable-catalog", ...base, poster: ref};
  const local = catalog("design-assets");
  local.resources.push(target);
  put(ref.slice(1), "keep");
  put("guides/design-assets/catalog.json", JSON.stringify(local));
  put("guides/openmotion/catalog.json", "{");
  try {
    const result = (await app.call("deleteDesignResource", {catalog:"design-assets", id:target.id, expected:target})).data;
    expect(result).toEqual({removed_files: [ref, "/guides/design-assets/unreadable-catalog/"]});
    expect(existsSync(file(ref))).toBe(false);
    expect(readFileSync(resolve(lib, "guides/openmotion/catalog.json"), "utf8")).toBe("{");
    expect(entry("design-assets",target.id)).toBeUndefined();
  } finally {
    put("guides/openmotion/catalog.json", JSON.stringify(upstream));
  }
});

test("project cache and permanent resources keep identical references and content hashes", async () => {
  expect(isProjectCache({ source: "工作台项目《春天》" })).toBe(true);
  expect(isProjectCache({ source: "导演台原创" })).toBe(true);
  expect(isProjectCache({ source: "Forma 原创" })).toBe(true);
  expect(isProjectCache({ source: "GitHub · Forma 原创" })).toBe(false);
  expect(isProjectCache({ source: "用户提供的工程文件" })).toBe(false);
  const id = "cached-waves";
  const saved = (await app.call("saveDesignResource", { catalog:"design-assets", id, expected:null,
    entry:{ ...base, project_id: 7 }, files:[{ role:"poster", name:"image.png", data_base64:png }] })).data as { entry: Entry };
  expect(saved.entry).toMatchObject({storage:"project_cache",project_id:7});
  const hash = () => catalogUnits("design-assets",lib).units.find(item => item.manifest.id === "templates/assets." + id)!.content_hash;
  const previous = hash();
  const references = resolveAnnotationResources(lib,[id]);
  expect(references[0]?.id).toBe(id);
  const args = {items:[{id,expected:saved.entry}],operation:{kind:"promote"}};
  await app.call("manageDesignResources",args);
  expect(entry("design-assets",id)).toEqual({...saved.entry,storage:"long_term"});
  expect(hash()).toBe(previous);
  expect(resolveAnnotationResources(lib,[id])).toEqual(references);
  expect(existsSync(file(saved.entry.poster!))).toBe(true);
  await expect(app.call("manageDesignResources",args)).rejects.toThrow("已被修改");
});

test("batch removal validates every snapshot first and keeps shared or unregistered files", async () => {
  const local=catalog("design-assets");
  const first={...base,id:"first-cache",poster:"/guides/design-assets/first-cache/common.png"};
  const second={...base,id:"second-cache",poster:"/guides/design-assets/second-cache/remove.png"};
  const keep="/guides/design-assets/second-cache/unlisted.png";
  for(const url of [first.poster,second.poster,keep]) put(url.slice(1),"sample");
  local.resources.push(first,second,{...base,id:"keep-common",poster:first.poster});
  put("guides/design-assets/catalog.json",JSON.stringify(local));
  const items=[first,second].map(expected=>({id:expected.id,expected}));
  const operation={kind:"delete",delete_files:true};
  await expect(app.call("manageDesignResources",{items:[items[0],{id:second.id,expected:{}}],operation})).rejects.toThrow("已被修改");
  expect(catalog("design-assets")).toEqual(local);
  await expect(app.call("manageDesignResources",{items:[items[0],items[0]],operation})).rejects.toThrow("重复");
  expect(existsSync(file(second.poster))).toBe(true);
  expect((await app.call("manageDesignResources",{items,operation})).data).toEqual({count:2,removed_files:[second.poster]});
  expect(existsSync(file(second.poster))).toBe(false);
  expect(existsSync(file(first.poster))).toBe(true);
  expect(existsSync(file(keep))).toBe(true);
  const retained=entry("design-assets","keep-common");
  await app.call("manageDesignResources",{items:[{id:retained.id,expected:retained}],operation:{kind:"delete"}});
  expect(existsSync(file(first.poster))).toBe(true);
});

test("reverse styles install once as permanent resources and supply guidance for annotations", async () => {
  const packet: ReversePacket = {
    schema: "director-reverse-distillation/v1", title: "测试", script: "私有原稿", roi_format: "",
    references: [], scenes: [], studies: [],
    styles: { visual: {
      kind: "visual", clipId: "a".repeat(64), name: "分区显色", description: "随节奏改变色块",
      rules: [{ group: "揭示", title: "逐格显色", when: "开场", apply: "依次照亮", avoid: "全亮", check: "色差", times: [[0,1]] }],
    } },
  };
  const save = async (name: string, args: unknown) => (await app.call(name, args)).data;
  const id = "reverse-demo";
  const input = async (slug: string) => ({ slug, kind: "visual" as const,
    digest: await reverseSkillDigest(buildReverseSkill(packet, slug, "visual")) });
  await expect(installReverseSkill(packet, {slug: id, kind: "visual", digest: "0".repeat(64)}, 9, save, lib)).rejects.toThrow("已变化");
  expect(entry("design-assets", id)).toBeUndefined();
  expect(await installReverseSkill(packet, await input(id), 9, save, lib)).toEqual({ id, reused: false });
  expect(await installReverseSkill(packet, await input("second-name"), 9, save, lib)).toEqual({ id, reused: true });
  expect(entry("design-assets", "second-name")).toBeUndefined();
  expect(entry("design-assets", id)).toMatchObject({ storage: "long_term", kind: "recipe", project_id: 9 });
  expect(resolveAnnotationResources(lib, [id])).toHaveLength(1);
  const guide = (await focusGuidance(lib, [], [{id}])).items[0]!;
  expect(guide.excerpt).toContain("逐格显色");
  expect(guide.excerpt).not.toContain("私有原稿");
});

test("catalog changes reach a warm custom registry without manual refresh",async()=>{
  const id="registry-sample";
  const read=async(refresh=false)=>{
    const result=(await app.call("listDesignUnits",{system_id:"core",query:"登记样本",refresh})).data as {units:{name:string;origin:string}[]};
    return result.units.map(u=>[u.name,u.origin]);
  };
  const save=async(title:string,expected:Entry|null)=>
    ((await app.call("saveDesignResource",{catalog:"design-assets",id,expected,entry:{...base,title}})).data as {entry:Entry}).entry;
  expect(await read(true)).toEqual([]);
  const first=await save("登记样本甲",null);
  expect(await read()).toEqual([["登记样本甲","catalog"]]);
  const second=await save("登记样本乙",first);
  expect(await read()).toEqual([["登记样本乙","catalog"]]);
  await expect(save("登记样本丙",first)).rejects.toThrow("已被修改");
  expect(await read()).toEqual(await read(true));
  await app.call("deleteDesignResource",{catalog:"design-assets",id,expected:second});
  expect(await read()).toEqual([]);
  expect(await read(true)).toEqual([]);
});

test("风格索引仅引用专项路线，普通编辑保留，解除不删除公共栈", async () => {
  const system_id = "core";
  const stack = {system_id, id:"recipes/tech-test-stack"};
  const route = {system_id, id:"recipes/tech-test-route"};
  for (const ref of [stack,route]) {
    await app.call("intakeUnit",{system_id,unit:{
      id:ref.id,kind:"recipe",version:"1.0.0",name:ref.id,
      tags:["forma-tech-v1",ref===stack?"主技术栈":"技术路线"],
      source:{origin:"自制",license:"自制"},relations:{uses:ref===route?[stack.id]:[]}
    }});
  }
  const save = async (id:string, expected:Entry|null, refs?:typeof route[]) =>
    ((await app.call("saveDesignResource",{catalog:"design-assets",id,expected,
      entry:{...base,title:id,...(refs && {tech_routes:refs})}})).data as {entry:Entry}).entry;
  const id="style-index-one";
  await expect(save(id,null,[stack])).rejects.toThrow("风格专项路线");
  await expect(save(id,null,[route,route])).rejects.toThrow("重复");
  const first=await save(id,null,[route]);
  expect(entry("design-assets",id).tech_routes).toEqual([route]);
  await expect(save("style-index-two",null,[route])).rejects.toThrow("已有所属风格");
  const kept=await save(id,first);
  expect(kept.tech_routes).toEqual([route]);
  const cleared=await save(id,kept,[]);
  expect(cleared.tech_routes).toBeUndefined();
  expect((await app.call("getDesignUnit",stack)).data).toBeDefined();
  expect((await app.call("getDesignUnit",route)).data).toBeDefined();
});

test("资源面板可单独指定分支，普通保存保留，清空恢复自动",async()=>{
  const system_id="core";
  const main={system_id,id:"recipes/tech-picker-main",role:"main"};
  const branch={system_id,id:"recipes/tech-picker-branch",role:"branch"};
  for (const ref of [main,branch]) await app.call("intakeUnit",{system_id,unit:{
    id:ref.id,kind:"recipe",name:ref.role,version:"1.0.0",source:{origin:"自制",license:"自制"},
    tags:["forma-tech-v1",ref===main?"主技术栈":"分支技术栈"],relations:{uses:ref===main?[]:[main.id]}
  }});
  const save=async(expected:Entry|null,user_stacks?:typeof main[]) =>
    ((await app.call("saveDesignResource",{catalog:"design-assets",id:"picker-test",expected,
      entry:{...base,...(user_stacks && {user_stacks})}})).data as {entry:Entry}).entry;
  await expect(save(null,[{...main,role:"branch"}])).rejects.toThrow("类型不符");
  await expect(save(null,[main,main])).rejects.toThrow("重复");
  const first=await save(null,[branch]);
  expect(first.user_stacks).toEqual([{...branch,name:"branch",version:"1.0.0"}]);
  const kept=await save(first);
  expect(kept.user_stacks).toEqual(first.user_stacks);
  const both=await save(kept,[main,branch]);
  expect(both.user_stacks).toHaveLength(2);
  expect((await save(both,[])).user_stacks).toBeUndefined();
});
