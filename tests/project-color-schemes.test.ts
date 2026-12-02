import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";

const root = resolve(import.meta.dir, "..");
const makeDir = () => mkdtempSync(resolve(root, "work/project-palette-"));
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
    const { id: run } = (await app.call("createRun", { project_id: id })).data as { id: number };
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
