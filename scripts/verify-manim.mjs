// Opt-in local proof. No dependency install, network activity or capability status mutations.
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, writeFile, readFile, readdir } from "node:fs/promises";
import { promisify } from "node:util";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = fileURLToPath(new URL("..", import.meta.url));
const work = resolve(root, "work");
const run = promisify(execFile);
const runCommand = (cmd, args, cwd = root) => run(cmd, args, { cwd, timeout: 120_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
let stage = "manim --version";
try {
  const { stdout, stderr } = await runCommand("manim", ["--version"]);
  const version = (stdout || stderr).trim();
  if (!/^Manim Community v\d+/m.test(version)) throw new Error("需要 Manim 社区版，不能使用同名但接口不同的引擎");
  await mkdir(work, { recursive: true });
  const out = await mkdtemp(resolve(work, "manim-proof-"));
  const scene = resolve(out, "fixture.py");
  await writeFile(scene, [
    "from manim import Scene, Circle, Square, Create, Transform",
    "",
    "class DirectorProof(Scene):",
    "    def construct(self):",
    "        shape = Circle()",
    "        self.play(Create(shape), run_time=1)",
    "        self.play(Transform(shape, Square()), run_time=1)",
    "",
  ].join("\n"));
  stage = "render";
  await runCommand("manim", ["-ql", "--media_dir", out, "--disable_caching", scene, "DirectorProof"], out);
  const matching = (await readdir(out, { recursive: true })).filter(path => basename(path) === "DirectorProof.mp4");
  if (matching.length !== 1) throw new Error("未生成唯一的预期成片");
  const output = resolve(out, matching[0]);
  stage = "probe";
  const probe = JSON.parse((await runCommand("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames",
    "-show_entries", "stream=width,height,avg_frame_rate,nb_read_frames:format=duration", "-of", "json", output])).stdout);
  const video = probe.streams?.[0];
  const duration = Number(probe.format?.duration);
  const frames = Number(video?.nb_read_frames);
  const [numerator, denominator] = String(video?.avg_frame_rate).split("/").map(Number);
  const fps = numerator / denominator;
  if (!video?.width || !video?.height || !Number.isFinite(duration) || Math.abs(duration - 2) > .15 || !Number.isFinite(fps) || fps <= 0 ||
      !Number.isFinite(frames) || Math.abs(frames - 2 * fps) > 1) throw new Error("成片时长、帧率或帧数异常");
  stage = "decode";
  await runCommand("ffmpeg", ["-v", "error", "-xerror", "-i", output, "-map", "0:v:0", "-f", "null", "-"]);
  const receipt = { status: "verified-on-this-machine", tool: "manim", version, environment: process.platform + "-" + process.arch,
    at: new Date().toISOString(), output, sha256: createHash("sha256").update(await readFile(output)).digest("hex"),
    frames, fps, seconds: duration, width: video.width, height: video.height, decoded: true };
  await writeFile(resolve(out, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n");
  console.log(JSON.stringify(receipt, null, 2));
} catch (error) {
  console.error(JSON.stringify({ status: "not-verified", tool: "manim", stage,
    reason: error.code === "ENOENT" ? "本机缺少对应命令；未安装、未接通。" : (error.stderr || error.message).trim().slice(-1500) }));
  process.exitCode = 1;
}
