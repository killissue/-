#!/usr/bin/env node
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { accessSync, constants, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { mediaTool } from "../../scripts/lib/media-tools.mjs";
import { compileEffectcraftPlan } from "./plan.mjs";

const version = "0.27.0";
const win = process.platform === "win32";
const root = fileURLToPath(new URL("../../", import.meta.url));
const maxInputBytes = 512 * 1024;
const maxReceiptArtifactBytes = 256 * 1024 * 1024;

function exists(path) {
  try { lstatSync(path); return true; }
  catch (err) { if (err.code === "ENOENT") return false; throw err; }
}
function executable(path) {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, win ? constants.F_OK : constants.X_OK);
    return true;
  } catch { return false; }
}
function fromPath(name) {
  const leaf = win && !/\.exe$/i.test(name) ? name + ".exe" : name;
  for (const entry of (process.env.PATH ?? process.env.Path ?? "").split(delimiter)) {
    const base = entry.trim().replace(/^"(.*)"$/, "$1");
    if (!isAbsolute(base)) continue;
    const path = resolve(base, leaf);
    if (executable(path)) return path;
  }
}
function effectcraftBin() {
  const env = process.env.FORMA_EFFECTCRAFT_BIN?.trim();
  const candidate = env
    ? isAbsolute(env) ? env : /^[a-z0-9_.-]+$/i.test(env) ? fromPath(env) : undefined
    : fromPath("effectcraft-cli");
  if (!candidate || !executable(candidate))
    throw new Error("缺少 EffectCraft CLI；请安装官方 v0.27.0，并设置 FORMA_EFFECTCRAFT_BIN 为可执行文件绝对路径或加入 PATH（不会自动安装）。");
  return candidate;
}
function invoke(binary, args, options = {}) {
  const r = spawnSync(binary, args, {
    encoding: "utf8", timeout: 180000, windowsHide: true,
    maxBuffer: 24 * 1024 * 1024, ...options,
  });
  if (r.error || r.status !== 0 || r.signal)
    throw new Error(`${basename(binary)} 执行失败：${(r.error?.message || r.stderr?.trim() || r.stdout?.trim() || String(r.status)).slice(0, 4000)}`);
  return r;
}
function versionReport(binary, args, cwd) {
  const r = invoke(binary, args, { timeout: 8000, cwd });
  return (r.stdout.trim() || r.stderr.trim()).split(/\r?\n/)[0];
}
function probe() {
  const report = { schema: "forma-effectcraft-probe/v1", ok: false, ready: false, expectedVersion: version,
    version: null, cli: null, ffmpeg: null, ffprobe: null, reason: null };
  try {
    report.cli = effectcraftBin();
    const text = versionReport(report.cli, ["--version"], tmpdir());
    const found = /^effectcraft-cli\s+(\S+)\s*$/i.exec(text)?.[1];
    report.version = found ?? text;
    if (found !== version) throw new Error(`只验证过 EffectCraft ${version}；当前为 ${report.version}，拒绝使用未验证版本。`);
    report.ffmpeg = mediaTool("ffmpeg", root);
    report.ffprobe = mediaTool("ffprobe", root);
    versionReport(report.ffmpeg, ["-version"], tmpdir());
    versionReport(report.ffprobe, ["-version"], tmpdir());
    report.ok = report.ready = true;
  } catch (err) { report.reason = err.message; }
  return report;
}
function readBounded(path, limit) {
  const st = statSync(path);
  if (!st.isFile() || st.size < 1 || st.size > limit) throw new Error(`无效文件或超过大小限制：${basename(path)}`);
  return readFileSync(path);
}
function jsonResult(r) {
  try { return JSON.parse(r.stdout); } catch { throw new Error("EffectCraft 未返回有效 JSON"); }
}
function artifact(dir, name, kind) {
  const bytes = readBounded(join(dir, name), maxReceiptArtifactBytes);
  return { file: name, type: kind, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}
function parseRatio(value) {
  const [a, b] = String(value).split("/").map(Number);
  return b ? a / b : NaN;
}
function checkPng(path, plan) {
  const b = readBounded(path, 32 * 1024 * 1024);
  if (b.length < 33 || !b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
    b.subarray(12, 16).toString() !== "IHDR" || b.readUInt32BE(16) !== plan.width || b.readUInt32BE(20) !== plan.height)
    throw new Error("EffectCraft 预览帧为空或尺寸不匹配");
}
function assertComp(info, plan, comp) {
  const c = info?.activeComp;
  if (c?.name !== comp || c.width !== plan.width || c.height !== plan.height ||
      c.frameRate !== plan.fps || !Number.isFinite(c.duration) || Math.abs(c.duration - plan.frames / plan.fps) > 1e-5 ||
      !Array.isArray(c.layers) || c.layers.length !== plan.layers.length + 1 ||
      !c.layers.some(l => l.name === "Forma Background") ||
      !plan.layers.every(p => c.layers.some(l => l.name === "Layer_" + p.id)))
    throw new Error("重新打开的原生工程与合成计划不符");
}
function assertNativeRender(report, plan, comp) {
  const record = report?.rendered;
  if (!Array.isArray(record) || record.length !== 1 || record[0].comp !== comp || record[0]?.timing?.frames !== plan.frames)
    throw new Error("EffectCraft 未返回与计划一致的已渲染帧数");
}
function independentVideoCheck(deps, file, plan, cwd) {
  const info = jsonResult(invoke(deps.ffprobe, [
    "-v", "error", "-protocol_whitelist", "file", "-format_whitelist", "mov",
    "-count_frames", "-show_streams", "-show_format", "-of", "json", file,
  ], { cwd }));
  const stream = info.streams?.find(s => s.codec_type === "video");
  const duration = Number(stream?.duration ?? info.format?.duration);
  if (!stream || stream.codec_name !== "h264" || stream.width !== plan.width || stream.height !== plan.height ||
      parseRatio(stream.r_frame_rate) !== plan.fps || Number(stream.nb_read_frames) !== plan.frames ||
      !Number.isFinite(duration) || Math.abs(duration - plan.frames / plan.fps) > 1 / plan.fps ||
      info.streams.some(s => s.codec_type === "audio"))
    throw new Error("原生视频规格、帧数、时长或音轨与声明不符");
  invoke(deps.ffmpeg, ["-v", "error", "-xerror", "-protocol_whitelist", "file", "-format_whitelist", "mov", "-i", file, "-map", "0:v:0", "-f", "null", "-"], { cwd });
  return { codec: stream.codec_name, width: stream.width, height: stream.height, fps: plan.fps,
    frames: Number(stream.nb_read_frames), duration, decoded: true, audio: false };
}
function isolatedEnvironment(stage) {
  const home = join(stage, ".home");
  mkdirSync(home);
  return {
    ...process.env, HOME: home, USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, ".config"), XDG_CACHE_HOME: join(home, ".cache"),
    XDG_DATA_HOME: join(home, ".local", "share"), APPDATA: join(home, "AppData", "Roaming"),
    LOCALAPPDATA: join(home, "AppData", "Local"),
  };
}
function render({ input, output, lottie }) {
  const rawBytes = readBounded(resolve(input), maxInputBytes);
  const { plan, comp, commands } = compileEffectcraftPlan(JSON.parse(rawBytes.toString("utf8")));
  const candidate = resolve(output), parent = realpathSync(dirname(candidate)), destination = join(parent, basename(candidate));
  if (exists(destination)) throw new Error("请指定不存在的新输出目录；不覆盖旧项目");
  const lib = relative(join(realpathSync(root), "library"), destination);
  if (!lib || (!isAbsolute(lib) && lib !== ".." && !lib.startsWith(".." + sep)))
    throw new Error("制作产物不能写入资料库目录");
  const dependencies = probe();
  if (!dependencies.ready) throw new Error(dependencies.reason);
  const stage = mkdtempSync(join(parent, ".forma-effectcraft-"));
  try {
    const env = isolatedEnvironment(stage), options = { cwd: stage, env }, binary = dependencies.cli;
    const native = (...args) => jsonResult(invoke(binary, args, options));
    const project = join(stage, "composition.ecproj"), video = join(stage, "composition.mp4"), preview = join(stage, "preview.png");
    const commandFile = join(stage, "native-commands.json");
    writeFileSync(commandFile, JSON.stringify(commands, null, 2), { flag: "wx" });
    writeFileSync(join(stage, "plan.json"), JSON.stringify(plan, null, 2), { flag: "wx" });
    native("run", "--empty", "--json", "--commands", commandFile, "--save-as", project);
    // This is our own generated, local file, never a user-supplied native project.
    JSON.parse(readBounded(project, maxReceiptArtifactBytes).toString("utf8"));
    assertComp(native("info", "--project", project, "--json"), plan, comp);
    const frame = Math.floor(plan.frames / 2), time = String(frame / plan.fps);
    native("render-frame", "--comp", comp, "--time", time, "--out", preview, "--project", project, "--json");
    checkPng(preview, plan);
    const reported = native("render", "--comp", comp, "--out", video, "--format", "h264", "--audio", "off", "--project", project, "--json");
    assertNativeRender(reported, plan, comp);
    const checked = independentVideoCheck(dependencies, video, plan, stage);
    const files = [
      artifact(stage, "composition.ecproj", "effectcraft-project"), artifact(stage, "composition.mp4", "mp4"),
      artifact(stage, "preview.png", "png"), artifact(stage, "plan.json", "effectcraft-composition-plan"),
      artifact(stage, "native-commands.json", "evidence"),
    ];
    let lottieReport = null;
    if (lottie) {
      const target = join(stage, "composition.lottie.json");
      const exported = native("exec", "file.exportLottie", "--params", JSON.stringify({ comp, path: target, textAsShapes: true }), "--project", project, "--json");
      const l = JSON.parse(readBounded(target, 32 * 1024 * 1024).toString("utf8"));
      if (!Array.isArray(exported.warnings) || exported.warnings.length || l.w !== plan.width || l.h !== plan.height ||
        l.fr !== plan.fps || l.op - l.ip !== plan.frames || !Array.isArray(l.layers) || !l.layers.length)
        throw new Error("Lottie 导出不完整、存在不支持项或与合成规格不符");
      const roundtrip = join(stage, "roundtrip.ecproj");
      const imported = native("exec", "file.importLottie", "--empty", "--params", JSON.stringify({ path: target }), "--save-as", roundtrip, "--json");
      if (!Array.isArray(imported?.result?.warnings) || imported.result.warnings.length)
        throw new Error("EffectCraft 重新导入 Lottie 未通过");
      const roundPreview = join(stage, "roundtrip.png");
      native("render-frame", "--time", time, "--out", roundPreview, "--project", roundtrip, "--json");
      checkPng(roundPreview, plan);
      files.push(artifact(stage, "composition.lottie.json", "lottie"), artifact(stage, "roundtrip.ecproj", "evidence"),
        artifact(stage, "roundtrip.png", "evidence"));
      lottieReport = { exportWarnings: exported.warnings, importWarnings: imported.result.warnings,
        nativeReimportRendered: true, thirdPartyPlayerVerified: false };
    }
    const receipt = {
      schema: "forma-effectcraft-receipt/v1", ok: true, version: dependencies.version,
      backend: "effectcraft-cli native renderer", renderer: reported.rendered[0].timing.renderer,
      inputSha256: createHash("sha256").update(rawBytes).digest("hex"),
      projectReopened: true, previewFrame: frame, video: checked, lottie: lottieReport, artifacts: files,
      notes: ["no external media, scripts, expressions, audio or project input", "third-party Lottie playback is not verified"],
    };
    // Destination must not exist; no overwrites, no arbitrary user-controlled artifact names.
    mkdirSync(destination);
    for (const file of files) renameSync(join(stage, file.file), join(destination, file.file));
    // Prove moved native project still opens, so the staging directory can be deleted.
    assertComp(native("info", "--project", join(destination, "composition.ecproj"), "--json"), plan, comp);
    writeFileSync(join(destination, "receipt.json"), JSON.stringify(receipt, null, 2), { flag: "wx" });
    return receipt;
  } finally { rmSync(stage, { recursive: true, force: true }); }
}
function parseArgs(argv) {
  const [name, ...args] = argv;
  if (name === "probe" && !args.length) return { name };
  if (name !== "render") throw new Error("用法：node integrations/effectcraft/cli.mjs probe | render --input PLAN.json --output 新目录 [--lottie]");
  const options = { name, lottie: false };
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (seen.has(arg)) throw new Error("参数重复");
    seen.add(arg);
    if (arg === "--lottie") options.lottie = true;
    else if (arg === "--input" || arg === "--output") {
      const value = args[++i];
      if (!value || value.startsWith("--")) throw new Error("缺少参数值");
      options[arg.slice(2)] = value;
    } else throw new Error(`未知参数：${arg}`);
  }
  if (!options.input || !options.output) throw new Error("必须指定 --input 和 --output");
  return options;
}

try {
  const args = parseArgs(process.argv.slice(2));
  // Probe is a read-only report; missing dependencies are reflected in ready=false.
  const value = args.name === "probe" ? probe() : render(args);
  console.log(JSON.stringify(value, null, 2));
} catch (err) {
  console.error(JSON.stringify({ schema: "forma-effectcraft-error/v1", ok: false, message: err.message }));
  process.exitCode = 1;
}
