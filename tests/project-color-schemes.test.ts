import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { normalizeProjectPalette, projectPalettePresets } from "../shared/project-palette";

const root = resolve(import.meta.dir, "..");
const makeDir = () => testDir("project-palette");
const legacySlug = "material-color-utilities";
const colors = { primary: "#6750A4", onPrimary: "#FFFFFF", primaryContainer: "#E9DDFF", secondary: "#625B71",
  tertiary: "#7E5260", error: "#BA1A1A", surface: "#FDF7FF", outline: "#7A757F", custom: "#012345" };
const legacy = { seed: "#6750A4", variant: "tonal-spot", light: colors, dark: { ...colors, primary: "#CFBDFE" } };
type App = Awaited<ReturnType<typeof createApplication>>;
const close = (app: App) => { app.reader.raw.close(); app.raw.close(); };
const list = async (app: App, id: number) => (await app.call("listColorSchemes", { project_id: id })).data as { schemes: typeof legacy[] };
const capabilities = async (app: App) => ((await app.call("listCapabilities")).data as { capabilities: { slug: string }[] }).capabilities;
const pack = async (app: App, id: number) => JSON.parse(((await app.call("buildTaskPack", { project_id: id })).data as { json: string }).json).design;
const frozen = (app: App, id: number) => (app.raw.query("SELECT task_pack_json FROM runs WHERE id = ?").get(id) as { task_pack_json: string }).task_pack_json;

test("selecting a preset saves one project copy and does not change another project or a frozen task", async () => {
  const app = await createApplication(root, makeDir(), false);
  try {
    for (const palette of Object.values(projectPalettePresets)) expect(normalizeProjectPalette(palette).order).toHaveLength(5);
    const makeProject = async (name: string) => ((await app.call("createProject", { name, goal: "", script: "" })).data as { id: number }).id;
    const project_id = await makeProject("选预置");
    const other = await makeProject("保留未指定");
    const run = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id })).data as { id: number }).id;
    const initial = frozen(app, run);
    expect((await list(app, project_id)).schemes).toHaveLength(0);
    const chosen = { project_id, preset_id: "deep-sea" };
    const [first, retry] = await Promise.all([app.call("selectPalettePreset", chosen), app.call("selectPalettePreset", chosen)]);
    expect(first.data).toEqual(retry.data);
    expect((await list(app, project_id)).schemes).toHaveLength(1);
    expect((await pack(app, project_id)).colorSchemes).toEqual([expect.objectContaining({ selected: true,
      palette: normalizeProjectPalette(projectPalettePresets["deep-sea"]) })]);
    expect((await list(app, other)).schemes).toHaveLength(0);
    expect(frozen(app, run)).toBe(initial);
    await app.call("selectPalettePreset", { project_id, preset_id: "warm-paper" });
    expect((await list(app, project_id)).schemes).toHaveLength(2);
    expect((await pack(app, project_id)).colorSchemes[0].palette.name).toBe("纸页暖棕");
    await expect(app.call("selectPalettePreset", { project_id, preset_id: "unknown" })).rejects.toThrow("参数校验");
  } finally { close(app); }
});

test("native palette import accepts one palette and user-defined roles; rejects invalid or absent colors", async () => {
  const app = await createApplication(root, makeDir(), false);
  try {
    const { id } = (await app.call("createProject", { name: "Custom palette", goal: "", script: "" })).data as { id: number };
    const dark = { background: "#17151C", foreground: "#F2EDE4", accent: "#E9FF62" };
    await app.call("importColorScheme", { project_id: id, scheme_json: JSON.stringify({ dark }) });
    await app.call("createColorScheme", { project_id: id, light: { "海面高光": "#ABCDEF" } });
    expect((await list(app, id)).schemes[0]).toMatchObject({ seed: dark.background, variant: "", dark, light: {} });
    expect((await pack(app, id)).colorSchemes).toMatchObject([{ dark }, { light: { "海面高光": "#ABCDEF" } }]);
    await expect(app.call("importColorScheme", { project_id: id, scheme: { dark: { background: "black" } } })).rejects.toThrow("dark.background");
    await expect(app.call("importColorScheme", { project_id: id, scheme: { seed: "#111111" } })).rejects.toThrow("至少需要一个");
    await expect(app.call("importColorScheme", { project_id: id, scheme: { seed: "red", dark } })).rejects.toThrow("seed 必须");
  } finally { close(app); }
});

test("retiring the old capability on startup or restore keeps existing palettes and frozen task packs", async () => {
  const directory = makeDir();
  let app = await createApplication(root, directory, false);
  const copy = await createApplication(root, makeDir(), false);
  try {
    const { id } = (await app.call("createProject", { name: "Legacy palette", goal: "", script: "" })).data as { id: number };
    const capability = { name: "Fixture", description: "", version: "", repo_url: "", license: "", attribution: "", kind: "library", interfaces: [], inputs: "", outputs: "", checks: [], triggers: [], status: "registered-manual", notes: "" };
    await app.call("upsertCapability", { ...capability, slug: legacySlug });
    await app.call("upsertCapability", { ...capability, slug: "unrelated-capability" });
    await app.call("importColorScheme", { project_id: id, scheme: legacy });
    const { id: run } = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: id })).data as { id: number };
    const oldPack = frozen(app, run);
    const backup = (await app.call("exportAll", { include_logs: false })).data as { json: string };
    writeFileSync(resolve(directory, "capabilities-reconciled.json"), '{"version":1}');
    close(app);
    app = await createApplication(root, directory);
    expect(await capabilities(app)).not.toContainEqual(expect.objectContaining({ slug: legacySlug }));
    expect(await capabilities(app)).toContainEqual(expect.objectContaining({ slug: "unrelated-capability" }));
    expect((await list(app, id)).schemes[0]).toMatchObject(legacy);
    expect((await pack(app, id)).colorSchemes[0]).toMatchObject(legacy);
    expect(frozen(app, run)).toBe(oldPack);
    expect(readdirSync(resolve(directory, "backups")).some(name => name.endsWith(".db"))).toBe(true);
    await copy.call("importAll", { json: backup.json });
    expect(await capabilities(copy)).not.toContainEqual(expect.objectContaining({ slug: legacySlug }));
    expect((await list(copy, id)).schemes[0]).toMatchObject(legacy);
    expect(frozen(copy, run)).toBe(oldPack);
  } finally { close(app); close(copy); }
});

test("version 1 roles and gradient stops survive import, selection, task freezing, and backup", async () => {
  const app = await createApplication(root, makeDir(), false);
  const copy = await createApplication(root, makeDir(), false);
  try {
    const project = async (name: string) => ((await app.call("createProject", { name, goal: "", script: "" })).data as { id: number }).id;
    const pid = await project("Palette layout");
    const pid2 = await project("Other project");
    const put = async (project_id: number, scheme: unknown) =>
      ((await app.call("importColorScheme", { project_id, scheme })).data as { id: number }).id;
    const palette = {
      version: 1, name: "梅火微光",
      colors: { background: "#2A0E16", accent: "#8CBBC4" },
      order: ["accent", "background"],
      stops: [{at: 0, role: "background"}, {at: 100, role: "accent"}],
      preview: "pixel-dither",
    };
    const oldId = await put(pid, legacy);
    const { id: run } = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: pid })).data as { id: number };
    const oldPack = frozen(app, run);
    const nativeId = await put(pid, palette);
    const foreignId = await put(pid2, palette);
    expect((await pack(app, pid)).colorSchemes).toHaveLength(2);
    await app.call("selectColorScheme", { project_id: pid, id: oldId });
    expect((await pack(app, pid)).colorSchemes.map((x: { id: number }) => x.id)).toEqual([oldId]);
    await expect(app.call("selectColorScheme", { project_id: pid, id: foreignId })).rejects.toThrow("不属于该项目");
    expect((await pack(app, pid)).colorSchemes[0].id).toBe(oldId);
    await app.call("selectColorScheme", { project_id: pid, id: nativeId });
    const active = (await pack(app, pid)).colorSchemes;
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({ id: nativeId, selected: true, palette, seed: "#8CBBC4" });
    expect(frozen(app, run)).toBe(oldPack);
    const backup = (await app.call("exportAll", { include_logs: false })).data as { json: string };
    await copy.call("importAll", { json: backup.json });
    expect((await pack(copy, pid)).colorSchemes).toEqual(active);
    expect(frozen(copy, run)).toBe(oldPack);
    await app.call("selectColorScheme", { project_id: pid, id: null });
    expect((await pack(app, pid)).colorSchemes).toHaveLength(2);
    await app.call("selectColorScheme", { project_id: pid, id: nativeId });
    await app.call("deleteColorScheme", { id: nativeId });
    expect((await pack(app, pid)).colorSchemes[0].id).toBe(oldId);
  } finally { close(app); close(copy); }
});

test("malformed version 1 palettes are rejected without creating a card", async () => {
  const app = await createApplication(root, makeDir(), false);
  try {
    const { id } = (await app.call("createProject", { name: "Bad palettes", goal: "", script: "" })).data as { id: number };
    const input = { version: 1, name: "test", colors: { bg: "#ABCDEF", fg: "#17151C" } };
    const put = (override: object) => app.call("importColorScheme", { project_id:id, scheme_json: JSON.stringify({ ...input, ...override }) });
    await expect(put({ version: 2 })).rejects.toThrow("version");
    await expect(put({ order: ["bg", "bg"] })).rejects.toThrow("order");
    await expect(put({ stops: [{at: 0, role: "fg"}, {at: 70, role: "bg"}, {at: 40, role: "fg"}, {at: 100, role: "bg"}] })).rejects.toThrow("严格递增");
    await expect(put({ stops: [{at: 0, role: "bad"}, {at: 100, role: "bg"}] })).rejects.toThrow("未在 colors 中定义");
    await expect(put({ stops: [{at: 20, role: "fg"}, {at: 100, role: "bg"}] })).rejects.toThrow("以 100 结束");
    await expect(put({ preview: "pixel-dither" })).rejects.toThrow("需要 stops");
    await expect(put({ colors: { fg: "#888" } })).rejects.toThrow("#RRGGBB");
    expect((await list(app, id)).schemes).toHaveLength(0);
  } finally { close(app); }
});

test("retired bundled OpenDesign placeholders stay gone after import without deleting user-wired tools", async () => {
  const source = await createApplication(root, makeDir(), false);
  const fresh = await createApplication(root, makeDir(), false);
  try {
    const entry = { name: "旧登记", description: "本地索引曾镜像 152 套", version: "59e4f2a", repo_url: "", license: "", attribution: "",
      kind: "library", interfaces: [], inputs: "", outputs: "", checks: [], triggers: [], status: "wired", notes: "" };
    await source.call("upsertCapability", { ...entry, slug: "open-design-design-systems", wired_evidence: { kind: "user", ref: "测试夹具：用户确认接通" } });
    await source.call("upsertCapability", { ...entry, slug: "open-design", status: "registered-manual", notes: "V0.1 仅登记，执行由 Muse 在任务中手动完成。" });
    let exported = (await source.call("exportAll", { include_logs: false })).data as { json: string };
    await fresh.call("importAll", { json: exported.json });
    expect((await capabilities(fresh)).filter(c => c.slug.startsWith("open-design"))).toEqual([]);
    await source.call("upsertCapability", { ...entry, slug: "open-design", notes: "用户自行接通", wired_evidence: { kind: "user", ref: "用户自行接通确认" } });
    exported = (await source.call("exportAll", { include_logs: false })).data as { json: string };
    await fresh.call("importAll", { json: exported.json });
    expect((await capabilities(fresh)).filter(c => c.slug.startsWith("open-design")).map(c => c.slug)).toEqual(["open-design"]);
  } finally { close(source); close(fresh); }
});
