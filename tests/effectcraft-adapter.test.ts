import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileEffectcraftPlan } from "../integrations/effectcraft/plan.mjs";

const root = resolve(import.meta.dir, "..");
const cli = join(root, "integrations/effectcraft/cli.mjs");
const sample = join(root, "integrations/effectcraft/examples/signal-relay.json");
const samplePlan = () => JSON.parse(readFileSync(sample, "utf8"));
function command(args: string[], env = process.env, timeout = 20000) {
  return spawnSync("node", [cli, ...args], { env, cwd: root, encoding: "utf8", timeout });
}

test("EffectCraft plan compiles into a deterministic allowlist, not arbitrary CLI commands", () => {
  const compiled = compileEffectcraftPlan(samplePlan());
  expect(compileEffectcraftPlan(samplePlan())).toEqual(compiled);
  const allow = new Set(["comp.new", "layer.newSolid", "layer.newShape", "layer.newText", "prop.set", "prop.addKey", "effect.apply"]);
  expect(compiled.commands.every(c => allow.has(c.command))).toBe(true);
  expect(compiled.commands.filter(c => c.command === "effect.apply")).toEqual([
    { command: "effect.apply", params: { effect: "Gaussian Blur", layers: ["Layer_halo"] } },
  ]);
  const first = compiled.commands[0]!;
  expect(first.params).toMatchObject({ width: 640, height: 360, frameRate: 24, duration: 3 });
  const end = compiled.commands.find(c => c.command === "prop.addKey" && c.params.layer === "Layer_pulse" && c.params.time === 71 / 24);
  expect(end?.params.value).toEqual([496, 192, 0]);
});

test("EffectCraft plan rejects unknown keys, file input, injection, excessive budget and invalid timeline", () => {
  const fails = Array<() => unknown>(
    () => ({ ...samplePlan(), commands: [{ command: "file.open", params: { path: "x.ecproj" } }] }),
    () => ({ ...samplePlan(), asset: "../private.png" }),
    () => ({ ...samplePlan(), output: "/existing" }),
    () => ({ ...samplePlan(), width: 1920, height: 1080, frames: 300 }),
    () => ({ ...samplePlan(), width: 641 }),
    () => { const p = samplePlan(); p.layers[0].path = "C:/private.png"; return p; },
    () => { const p = samplePlan(); p.layers[0].id = "@id"; return p; },
    () => { const p = samplePlan(); p.layers[1].id = p.layers[0].id; return p; },
    () => { const p = samplePlan(); p.layers[0].fill = "url(http://bad.example)"; return p; },
    () => { const p = samplePlan(); p.layers[0].gaussianBlur = 1000; return p; },
    () => { const p = samplePlan(); p.layers[0].keyframes = { position: [{ frame: 1, value: [0, 0] }] }; return p; },
    () => { const p = samplePlan(); p.layers[0].keyframes = { position: [{ frame: 0, value: [0,0] }, { frame: 0, value: [1,1] }] }; return p; },
    () => { const p = samplePlan(); p.layers[0].keyframes = { position: [{ frame: 0, value: [0,0] }, { frame: p.frames, value: [1,1] }] }; return p; },
    () => { const p = samplePlan(); p.layers[0].keyframes = { expression: "eval(1)" }; return p; },
    () => { const p = samplePlan(); p.layers.find((l: any) => l.type === "text").font = "../bad.ttf"; return p; },
  );
  for (const bad of fails) expect(() => compileEffectcraftPlan(bad())).toThrow();
});

test("probe absence is honest; invalid render input or existing output never mutates files", () => {
  const tmp = mkdtempSync(join(tmpdir(), "effectcraft-reject-"));
  try {
    const env = { ...process.env, FORMA_EFFECTCRAFT_BIN: join(tmp, "missing") };
    const probe = command(["probe"], env);
    expect(probe.status).toBe(0);
    expect(JSON.parse(probe.stdout)).toMatchObject({ ready: false, ok: false, version: null });
    const invalid = join(tmp, "bad.json");
    writeFileSync(invalid, JSON.stringify({ ...samplePlan(), scripts: ["bad"] }));
    const dest = join(tmp, "new");
    const failed = command(["render", "--input", invalid, "--output", dest], env);
    expect(failed.status).not.toBe(0);
    expect(existsSync(dest)).toBe(false);
    const missing = command(["render", "--input", sample, "--output", dest], env);
    expect(missing.status).not.toBe(0);
    expect(existsSync(dest)).toBe(false);
    const original = join(tmp, "untouched");
    writeFileSync(original, "sentinel");
    const conflict = command(["render", "--input", sample, "--output", tmp], env);
    expect(conflict.status).not.toBe(0);
    expect(readFileSync(original, "utf8")).toBe("sentinel");
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

// Opt in with an actual installed v0.27.0 CLI. No mocked renderer, network or
// installation on the normal test path.
test.skipIf(!process.env.FORMA_EFFECTCRAFT_BIN)("native EffectCraft render receipt and optional Lottie round-trip are real", () => {
  const tmp = mkdtempSync(join(tmpdir(), "effectcraft-native-"));
  try {
    const dest = join(tmp, "result");
    const p = command(["probe"]);
    expect(JSON.parse(p.stdout)).toMatchObject({ ready: true, version: "0.27.0" });
    const r = command(["render", "--input", sample, "--output", dest, "--lottie"], process.env, 120000);
    if (r.status !== 0) throw Error(r.error?.message || r.stderr || r.stdout);
    const receipt = JSON.parse(readFileSync(join(dest, "receipt.json"), "utf8"));
    expect(receipt).toMatchObject({
      ok: true, projectReopened: true, version: "0.27.0",
      video: { width: 640, height: 360, fps: 24, frames: 72, duration: 3, codec: "h264", decoded: true, audio: false },
      lottie: { nativeReimportRendered: true, thirdPartyPlayerVerified: false, exportWarnings: [], importWarnings: [] },
    });
    expect(receipt.artifacts.map((a: any) => a.type)).toContain("effectcraft-project");
    expect(receipt.artifacts.map((a: any) => a.type)).toContain("mp4");
    expect(receipt.artifacts.map((a: any) => a.type)).toContain("lottie");
    for (const a of receipt.artifacts) {
      const bytes = readFileSync(join(dest, a.file));
      expect(bytes.length).toBe(a.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(a.sha256);
    }
    const again = command(["render", "--input", sample, "--output", dest]);
    expect(again.status).not.toBe(0);
    expect(JSON.parse(readFileSync(join(dest, "receipt.json"), "utf8"))).toEqual(receipt);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}, 150000);
