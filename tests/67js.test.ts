import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { get67jsIntegration } from "../runtime/67js-status";
import { assertFrozenRecipe, deliveryDirectory, inspectRenderedVideo, loadRecipe, reviewShots } from "../scripts/67js.mjs";
import { McpSession, runtimeOptions } from "../scripts/lib/67js-runtime.mjs";
import { buildStudioRecipe, initialStudioSettings, studioPreviewSchema } from "../shared/studio3d";
import { validateRecipe3d } from "../server/src/actions/lib/recipe3d";

const appRoot = resolve(import.meta.dir, "..");
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const temporary = () => mkdtempSync(resolve(appRoot, "work/67js-test-"));
function put(path: string, content: string) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, content); }

test("the studio keeps editable scene IDs and builds from the installed 67js presets", () => {
  const still = buildStudioRecipe(initialStudioSettings);
  const settings = { ...initialStudioSettings, subject: "module", light: "overcast", hdri: "studio-softbox", look: "noir", move: "orbit" } as const;
  const moving = buildStudioRecipe(settings);
  expect(validateRecipe3d(still).errors).toEqual([]);
  expect(validateRecipe3d(moving).errors).toEqual([]);
  expect(moving.environment).toMatchObject({ setup: "overcast", hdri: "studio-softbox", look: "noir" });
  expect(moving.nodes.filter(node => "parent" in node).every(node => node.parent === "subject")).toBe(true);
  const keys = moving.motion?.tracks[0]?.keyframes;
  expect(keys?.map(key => key.time)).toEqual([0, 1, 2, 3]);
  expect(keys?.[0]?.value).toEqual(moving.camera.eye);
  expect(keys?.[3]?.value).not.toEqual(moving.camera.eye);
  expect(studioPreviewSchema.safeParse({source:"template", settings, time:3}).success).toBe(true);
  expect(studioPreviewSchema.safeParse({source:"template", settings:{...settings, hdri:"https://example.com/sky.hdr"}, time:0}).success).toBe(false);
});

test("67js can reopen exported scenes with automatic fog", async () => {
  const session = Object.create(McpSession.prototype) as McpSession;
  session.tools = [{ name: "scene_create" }];
  const submitted: unknown[] = [];
  session.request = async (_method: string, params: unknown) => { submitted.push(params); return {}; };
  const recipe = { ...buildStudioRecipe(initialStudioSettings), environment: { setup: "studio", fogDensity: null } };
  await session.call("scene_create", { recipe });
  expect(submitted[0]).toMatchObject({ name: "scene_create", arguments: { recipe: { environment: { setup: "studio" } } } });
  expect((submitted[0] as { arguments: { recipe: { environment: object } } }).arguments.recipe.environment).not.toHaveProperty("fogDensity");
  expect(recipe.environment.fogDensity).toBeNull();
});

function verifiedFixture() {
  const root = temporary();
  const directory = resolve(root, "integrations/67js");
  const browser = resolve(root, "browser.exe");
  put(browser, "browser fixture");
  put(resolve(directory, "node_modules/67js/package.json"), JSON.stringify({ version: "0.19.0" }));
  put(resolve(directory, "node_modules/67js/bin/67js-mcp.mjs"), "engine fixture");
  const config = resolve(directory, "config.json");
  put(config, JSON.stringify({ schemaVersion: 1, packageVersion: "0.19.0", backend: "cpu", memory: 256, browser }));
  const ffmpeg = resolve(directory, "ffmpeg.exe");
  const ffprobe = resolve(directory, "ffprobe.exe");
  put(ffmpeg, "ffmpeg fixture"); put(ffprobe, "ffprobe fixture");
  const artifacts = ["preview.png", "review.png", "render.mp4"].map(name => {
    const path = resolve(root, "deliverables/check", name);
    put(path, name);
    return { path, sha256: hash(readFileSync(path)) };
  });
  const manifest = "deliverables/check/manifest.json";
  put(resolve(root, manifest), JSON.stringify({ version: "0.19.0", backend: "cpu", checks: { preview: true, review: true, render: true, videoDecoded: true }, artifacts }));
  put(resolve(directory, "verified.json"), JSON.stringify({ schemaVersion: 1, version: "0.19.0", backend: "cpu", config_sha256: hash(readFileSync(config)), verified_at: "2026-11-16T16:00:00.000Z", manifest, manifest_sha256: hash(readFileSync(resolve(root, manifest))), ffmpeg, ffprobe }));
  return { root, directory, config, manifest, artifacts, browser, ffmpeg, ffprobe };
}

test("67js health requires verified local dependencies and unchanged evidence", () => {
  expect(get67jsIntegration(temporary()).status).toBe("registered-manual");
  const fixture = verifiedFixture();
  expect(get67jsIntegration(fixture.root)).toMatchObject({ status: "wired", version: "0.19.0", backend: "cpu" });
  writeFileSync(fixture.config, readFileSync(fixture.config, "utf8").replace('"cpu"', '"gpu"'));
  expect(get67jsIntegration(fixture.root).status).toBe("registered-manual");
});

test("67js health downgrades changed media, missing browser and incompatible engine", () => {
  for (const change of [
    (fixture: ReturnType<typeof verifiedFixture>) => writeFileSync(fixture.artifacts[2]!.path, "different video"),
    (fixture: ReturnType<typeof verifiedFixture>) => unlinkSync(fixture.browser),
    (fixture: ReturnType<typeof verifiedFixture>) => put(resolve(fixture.directory, "node_modules/67js/package.json"), '{"version":"0.20.0"}'),
    (fixture: ReturnType<typeof verifiedFixture>) => unlinkSync(resolve(fixture.root, fixture.manifest)),
  ]) {
    const fixture = verifiedFixture();
    change(fixture);
    expect(get67jsIntegration(fixture.root).status).toBe("registered-manual");
  }
});

test("67js preserves previous batches and rejects output outside deliverables", () => {
  const root = temporary();
  const output = deliveryDirectory("deliverables/batch-1", root);
  put(resolve(output, "old.mp4"), "old render");
  expect(() => deliveryDirectory("deliverables/batch-1", root)).toThrow("已存在");
  expect(() => deliveryDirectory("../escape", root)).toThrow("deliverables");
  expect(readFileSync(resolve(output, "old.mp4"), "utf8")).toBe("old render");
  expect(existsSync(deliveryDirectory("deliverables/batch-2", root))).toBe(true);
});

const mediaTools = { ffmpeg: process.env.FFMPEG_PATH || "ffmpeg", ffprobe: process.env.FFPROBE_PATH || "ffprobe" };
const noMediaTools = Object.values(mediaTools).some(command => spawnSync(command, ["-version"]).status !== 0);

test.skipIf(noMediaTools)("67js counts actual variable-rate frames in one decode and rejects damaged packets", () => {
  const directory = temporary();
  const video = resolve(directory, "variable.mp4");
  execFileSync(mediaTools.ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=96x64:r=12:d=1",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
    "-vf", "select=not(eq(n\\,4)+eq(n\\,5))", "-fps_mode", "vfr", "-c:v", "libx264", "-c:a", "aac", video,
  ]);
  const expected = { width: 96, height: 64, frameCount: 10 };
  const metadata = inspectRenderedVideo(mediaTools, video, expected);
  expect(metadata.streams[0]).toMatchObject({ codec_name: "h264", nb_read_frames: "10", width: 96, height: 64 });
  expect(metadata.streams[0].duration).toBe("1.000000");
  expect(metadata.streams[1]?.codec_type).toBe("audio");
  expect(() => inspectRenderedVideo(mediaTools, video, { ...expected, frameCount: 11 })).toThrow("完整帧数");
  expect(() => inspectRenderedVideo(mediaTools, video, { ...expected, width: 128 })).toThrow("尺寸");

  const { packets } = JSON.parse(execFileSync(mediaTools.ffprobe, [
    "-v", "error", "-select_streams", "v:0", "-show_packets", "-show_entries", "packet=pos,size", "-of", "json", video,
  ], { encoding: "utf8" }));
  const bytes = readFileSync(video);
  const { pos, size } = packets[5];
  bytes.fill(0, Number(pos), Number(pos) + Number(size));
  const damaged = resolve(directory, "damaged.mp4");
  writeFileSync(damaged, bytes);
  expect(() => inspectRenderedVideo(mediaTools, damaged, expected)).toThrow("完整解码");
});

test("67js validates the actual frozen index hash and rejects unbound or stale recipes", () => {
  const source = { recipe_id: 2, content_hash: "latest" };
  const frozen = { index: { recipes3d: [{ id: 2, content_hash: "latest" }] }, recipes3d: [{ id: 2, counts: {} }] };
  expect(() => assertFrozenRecipe(frozen, source)).not.toThrow();
  expect(() => assertFrozenRecipe({ ...frozen, index: { recipes3d: [{ id: 2, content_hash: "old" }] } }, source)).toThrow("偏离");
  expect(() => assertFrozenRecipe({ recipes3d: [{ id: 2 }] }, source)).toThrow("未引用");
});

test("67js recipe lookup rejects cross-project IDs before opening an engine", async () => {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch() { return Response.json({ ok: true, data: { recipes: [{ id: 2, valid: true, content_hash: "hash", recipe: { format: "67js.scene" } }] } }); } });
  try {
    const recipe = await loadRecipe({ "project-id": "5", "recipe-id": "2" }, server.url.href);
    expect(recipe.source).toMatchObject({ project_id: 5, recipe_id: 2, content_hash: "hash" });
    await expect(loadRecipe({ "project-id": "5", "recipe-id": "99" }, server.url.href)).rejects.toThrow("不属于");
    await expect(loadRecipe({ "project-id": "0", "recipe-id": "2" }, server.url.href)).rejects.toThrow("正整数");
  } finally { server.stop(true); }
});

test("67js jobs are isolated between CLI and persistent MCP launches", () => {
  const fixture = verifiedFixture();
  for (const [name, value] of [
    ["ffmpeg-static", fixture.ffmpeg],
    ["ffprobe-static", { path: fixture.ffprobe }],
  ] as const) {
    const pkg = resolve(fixture.directory, "node_modules", name);
    put(resolve(pkg, "package.json"), JSON.stringify({ main: "index.cjs" }));
    put(resolve(pkg, "index.cjs"), `module.exports = ${JSON.stringify(value)};`);
  }
  const cli = runtimeOptions(fixture.root);
  const other = runtimeOptions(fixture.root);
  const mcp = runtimeOptions(fixture.root, "mcp");
  expect(cli).toMatchObject({ ffmpeg: fixture.ffmpeg, ffprobe: fixture.ffprobe });
  expect(cli.jobs).not.toBe(other.jobs);
  expect(cli.jobs).not.toBe(mcp.jobs);
  expect(mcp.jobs).toContain("mcp-");
});

test("67js review supports valid partial camera configurations", () => {
  for (const camera of [{}, { fov: 45 }, { projection: "orthographic", orthoScale: 4 }]) {
    const shots = reviewShots(camera);
    expect(shots).toHaveLength(3);
    expect(shots.every(shot => shot.camera.eye.every(Number.isFinite))).toBe(true);
  }
});

test("a failed MCP process launch closes without hanging", async () => {
  const session = new McpSession({ command: resolve(temporary(), "missing-engine.exe"), args: [] });
  await expect(session.initialize()).rejects.toThrow();
  await session.close();
});
