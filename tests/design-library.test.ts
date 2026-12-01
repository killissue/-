import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createApplication } from "../runtime/application";

type Entry = Record<string, unknown> & { id: string; title?: string; poster?: string; archive?: string };
const root = resolve(import.meta.dir, "..");
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0p8AAAAASUVORK5CYII=";
let app: Awaited<ReturnType<typeof createApplication>>;
let lib = "";
const put = (path: string, content: string | Buffer) => { mkdirSync(dirname(resolve(lib, path)), { recursive: true }); writeFileSync(resolve(lib, path), content); };
const catalog = (name: "design-assets" | "openmotion") => JSON.parse(readFileSync(resolve(lib, `guides/${name}/catalog.json`), "utf8")) as { commit?: string; resources: Entry[] };
const entry = (name: "design-assets" | "openmotion", id: string) => catalog(name).resources.find(item => item.id === id)!;
const file = (url: string) => resolve(lib, url.slice(1));

beforeAll(async () => {
  lib = mkdtempSync(resolve(root, "work/design-library-"));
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
  app = await createApplication(root, mkdtempSync(resolve(root, "work/design-library-data-")), false, { libraryDir: lib });
});
afterAll(() => { app.reader.raw.close(); app.raw.close(); });

const base = { kind: "design", title: "陶瓷按钮", summary: "按压反馈组件", keywords: ["按钮", "按钮", "交互"] };

test("local design resources can be created with uploaded files, edited with an up-to-date copy and have replaced files cleaned up", async () => {
  const archive = Buffer.from("zip-bytes");
  const created = (await app.call("saveDesignResource", { catalog: "design-assets", id: "ceramic-button", expected: null, entry: base,
    files: [{ role: "poster", name: "C:\\fakepath\\Preview Image.PNG", data_base64: png }, { role: "archive", name: "../../source.zip", data_base64: archive.toString("base64") },
      { role: "file", name: "notes.md", label: "说明", data_base64: Buffer.from("# 说明").toString("base64") }] })).data as { entry: Entry };
  expect(created.entry).toMatchObject({ id: "ceramic-button", origin: "local-design", source: "用户提供", keywords: ["按钮", "交互"],
    poster: "/guides/design-assets/ceramic-button/Preview-Image.png", archive: "/guides/design-assets/ceramic-button/source.zip",
    archiveSha256: createHash("sha256").update(archive).digest("hex"), files: [{ label: "说明", ref: "/guides/design-assets/ceramic-button/notes.md" }] });
  for (const url of ["/guides/design-assets/ceramic-button/Preview-Image.png", "/guides/design-assets/ceramic-button/source.zip"]) expect(existsSync(file(url))).toBe(true);
  expect(readFileSync(resolve(lib, "guides/design-assets/catalog.json"), "utf8").startsWith("{\n  ")).toBe(true);

  await expect(app.call("saveDesignResource", { catalog: "design-assets", id: "ceramic-button", expected: null, entry: base })).rejects.toThrow("已被本地设计资料使用");
  await expect(app.call("saveDesignResource", { catalog: "design-assets", id: "alpha", expected: null, entry: base })).rejects.toThrow("OpenMotion");
  await expect(app.call("saveDesignResource", { catalog: "openmotion", id: "new-one", expected: null, entry: base })).rejects.toThrow("上游目录只能编辑或删除");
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
  expect(updated.entry["archive"]).toBe("/guides/design-assets/ceramic-button/source.zip");
});

test("upstream OpenMotion entries can be edited and deleted directly while files still used elsewhere are kept", async () => {
  const alpha = entry("openmotion", "alpha");
  await expect(app.call("saveDesignResource", { catalog: "openmotion", id: "alpha", expected: alpha, entry: { ...base, title: "Alpha" },
    files: [{ role: "poster", name: "x.png", data_base64: png }] })).rejects.toThrow("不能上传文件");
  await app.call("saveDesignResource", { catalog: "openmotion", id: "alpha", expected: alpha, entry: { kind: "reference", title: "Alpha 改", summary: "A", keywords: ["参考"], source: "https://example.com/a" } });
  const raw = readFileSync(resolve(lib, "guides/openmotion/catalog.json"), "utf8");
  expect(raw.startsWith('{"commit":"abc1234"')).toBe(true);
  expect(entry("openmotion", "alpha")).toMatchObject({ title: "Alpha 改", keywords: ["参考"], poster: "/guides/openmotion/posters/shared.jpg" });

  const removedAlpha = (await app.call("deleteDesignResource", { catalog: "openmotion", id: "alpha", expected: entry("openmotion", "alpha") })).data as { removed_files: string[] };
  expect(removedAlpha.removed_files).toEqual([]);
  expect(existsSync(file("/guides/openmotion/posters/shared.jpg"))).toBe(true);
  const removedGamma = (await app.call("deleteDesignResource", { catalog: "openmotion", id: "gamma", expected: entry("openmotion", "gamma") })).data as { removed_files: string[] };
  expect(removedGamma.removed_files).toEqual(["/guides/openmotion/posters/own.jpg"]);
  expect(catalog("openmotion").resources.map(item => item.id)).toEqual(["beta"]);
  await expect(app.call("deleteDesignResource", { catalog: "openmotion", id: "gamma", expected: {} })).rejects.toThrow("不存在");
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
  expect(logs.filter(log => log.result === "success").map(log => log.action)).toEqual(["新增设计资料", "编辑设计资料", "编辑设计资料", "删除设计资料", "删除设计资料", "删除设计资料", "删除设计资料"]);
  expect(logs.some(log => log.result === "rejected")).toBe(true);
});

test("sound packs use the ordinary local catalog and accept playable attachments", async () => {
  const rhythm={catalog:"design-assets",id:"sound-fixture",expected:null,entry:{...base,kind:"sound",title:"落点音效"}};
  await expect(app.call("saveDesignResource",rhythm)).rejects.toThrow("至少需要一个可试听");
  const bytes=readFileSync(resolve(root,"library/guides/design-assets/sfx-cue-starter/soft-click.wav"));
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

  const local = catalog("design-assets"), upstream = catalog("openmotion");
  const target = { id: "ownership", ...base, poster: managed, files: [shared, own, other].map(ref => ({ ref })) };
  local.resources.push(target, { id: "borrower", ...base, files: [{ ref: owner + "/nested/shared%20cue.wav?preview=1" }] });
  upstream.resources.push({ id: "upstream-borrower", ...base, guide: managed + "#sample" });
  put("guides/design-assets/catalog.json", JSON.stringify(local));
  put("guides/openmotion/catalog.json", JSON.stringify(upstream));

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

test("an unreadable other catalog prevents attachment cleanup even when removing a local entry", async () => {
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
    expect(result).toEqual({removed_files: []});
    expect(readFileSync(file(ref), "utf8")).toBe("keep");
    expect(entry("design-assets",target.id)).toBeUndefined();
  } finally {
    put("guides/openmotion/catalog.json", JSON.stringify(upstream));
  }
});
