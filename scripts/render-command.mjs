import { existsSync } from "node:fs";
import { resolve } from "node:path";

const binaryName = value => value.replaceAll("\\", "/").split("/").at(-1).replace(/\.(?:exe|cmd|bat|ps1)$/i, "").toLowerCase();
const remotionBinary = value => /^(?:remotion[bd]?|@remotion\/cli)(?:@[^\s]+)?$/i.test(value);
const remotionScript = value => /(?:^|[\\/])(?:remotion[bd]?-cli\.[cm]?js|remotion[bd]?)$/i.test(value);
const wrapperFlags = new Set(["--yes", "-y", "--no-install", "--offline", "--prefer-offline", "--quiet", "-q", "--bun"]);
const wrapperValues = new Set(["--package", "-p", "--cache", "--userconfig", "--registry", "--prefix", "--cwd"]);
const booleanFlags = new Set(["muted", "sequence", "overwrite", "help", "quiet", "q", "enforce-audio-track", "disable-web-security", "ignore-certificate-errors", "headless", "bundle-cache", "disallow-parallel-encoding", "disable-shared-memory-capture", "for-seamless-aac-concatenation", "repro", "is-production", "dark-mode", "keyboard-shortcuts", "rspack", "enable-multiprocess-on-linux", "ask-ai"]);
const valueFlags = new Set(["output", "separate-audio-to", "codec", "audio-codec", "props", "config", "env-file", "height", "width", "fps", "duration", "concurrency", "pixel-format", "scale", "frames", "crf", "jpeg-quality", "image-format", "image-sequence-pattern", "browser-executable", "browser", "chrome-mode", "public-dir", "public-path", "port", "timeout", "log", "gl", "gop-size", "audio-bitrate", "video-bitrate", "x264-preset", "every-nth-frame", "number-of-gif-loops", "offthreadvideo-cache-size-in-bytes", "offthreadvideo-video-threads", "media-cache-size-in-bytes", "encoding-max-rate", "encoding-buffer-size", "binaries-directory", "hardware-acceleration", "color-space", "metadata", "sample-rate", "license-key"]);
const entryPoint = value => /[\\/]|\.[cm]?[jt]sx?$/i.test(value);
const uncertain = detail => { throw new Error(`无法可靠判明 Remotion render 输出：${detail}。请使用直接 CLI、明确的合成与输出路径；选项写成 --参数=值，或使用 --output=路径。`); };

function runnerCommand(command, start, npm = false) {
  let separated = false;
  for (let i = start; i < command.length; i++) {
    const token = command[i];
    if (token === "--") { separated = true; continue; }
    if (wrapperFlags.has(token) || /^--(?:package|cache|userconfig|registry|prefix|cwd)=.+$/.test(token)) continue;
    if (wrapperValues.has(token)) {
      if (!command[i + 1] || command[i + 1].startsWith("-")) uncertain(`${token} 缺少值`);
      i++;
      continue;
    }
    if (!remotionBinary(token)) uncertain(`不支持的启动参数或间接脚本 ${token}`);
    let offset = i + 1;
    if (command[offset] === "--") { offset++; separated = true; }
    if (npm && !separated && command.slice(offset).some(value => value.startsWith("-"))) uncertain("npm exec 的 Remotion 选项前需要 -- 分隔符");
    return { args: command.slice(offset), offset };
  }
  uncertain("未找到 Remotion 可执行命令");
}

function unwrap(command) {
  const executable = binaryName(command[0]);
  if (remotionBinary(executable)) return { args: command.slice(1), offset: 1 };
  if (["node", "bun"].includes(executable) && remotionScript(command[1] ?? "")) return { args: command.slice(2), offset: 2 };
  if (["node", "bun"].includes(executable) && /(?:^|[\\/])(?:npm|npx)-cli\.js$/i.test(command[1] ?? "")) {
    const nested = unwrap([/npx-cli\.js$/i.test(command[1]) ? "npx" : "npm", ...command.slice(2)]);
    return { args: nested.args, offset: nested.offset + 1 };
  }
  if (["npx", "bunx"].includes(executable)) return runnerCommand(command, 1);
  if (executable === "npm" && ["exec", "x"].includes(command[1])) return runnerCommand(command, 2, true);
  if (executable === "pnpm" && ["exec", "dlx"].includes(command[1])) return runnerCommand(command, 2);
  if (executable === "bun" && command[1] === "x") return runnerCommand(command, 2);
  uncertain("不支持通过 shell、npm run 或自定义脚本间接启动渲染");
}

export function analyzeRemotionRender(command) {
  const mentionsRemotion = command.some(value => /remotion/i.test(value));
  const opaqueRender = ["npm", "pnpm", "yarn", "bun"].includes(binaryName(command[0])) && command.includes("render");
  if (!mentionsRemotion && !opaqueRender) return null;
  if (!command.some(value => /(?:^|\W)render(?:Media|Still)?(?:\W|$)/i.test(value)) && !remotionBinary(binaryName(command[0])) && !command.some(remotionScript)) return null;
  const { args, offset } = unwrap(command);
  if (args[0] !== "render") {
    if (args.includes("render") || opaqueRender) uncertain("render 必须是明确的 Remotion 子命令");
    return null;
  }
  const positional = [];
  const paths = new Map();
  let sequence = false;
  let overwriteFalse = false;
  let separator = -1;
  for (let i = 1; i < args.length; i++) {
    const token = args[i];
    if (token === "--") { separator = offset + i; positional.push(...args.slice(i + 1)); break; }
    if (!token.startsWith("-")) { positional.push(token); continue; }
    const match = /^--([a-z][a-z0-9-]*)(?:=(.*))?$/i.exec(token);
    if (!match) uncertain(`不支持短选项 ${token}`);
    const [, name, inline] = match;
    let value = inline;
    if (booleanFlags.has(name)) {
      if (value === undefined && ["true", "false"].includes(args[i + 1])) value = args[++i];
      value ??= "true";
      if (!["true", "false"].includes(value)) uncertain(`${name} 需要 true 或 false`);
      if (name === "sequence") sequence = value === "true";
      if (name === "overwrite") {
        if (value !== "false") uncertain("不允许 --overwrite=true；历史批次必须保留");
        overwriteFalse = true;
      }
      continue;
    }
    if (value === undefined) {
      if (!valueFlags.has(name)) uncertain(`未知选项 --${name}；请用 --${name}=值 避免位置歧义`);
      if (!args[i + 1] || args[i + 1].startsWith("-")) uncertain(`--${name} 缺少值`);
      value = args[++i];
    }
    if (!value) uncertain(`--${name} 缺少值`);
    if (name === "output" || name === "separate-audio-to") {
      if (paths.has(name)) uncertain(`重复的 --${name}`);
      paths.set(name, value);
    }
  }
  let output = paths.get("output");
  if (output) {
    if (positional.length > 2 || (positional.length === 2 && !entryPoint(positional[0]))) uncertain("--output 与位置参数中的输出路径冲突");
  } else if (positional.length === 3 && entryPoint(positional[0])) output = positional[2];
  else if (positional.length === 2 && !entryPoint(positional[0]) && (sequence || /\.(?:mp4|webm|mov|mkv|ts|mp3|wav|aac|gif|m4a)$/i.test(positional[1]))) output = positional[1];
  else uncertain("缺少明确输出路径，或入口/合成/输出位置存在歧义；不使用默认 out 目录");
  if (!output || output.startsWith("-") || /^[a-z]+:\/\//i.test(output)) uncertain("输出必须是本地路径");
  const protectedCommand = [...command];
  if (!overwriteFalse) protectedCommand.splice(separator < 0 ? command.length : separator, 0, "--overwrite=false");
  return { output, secondaryOutputs: paths.has("separate-audio-to") ? [paths.get("separate-audio-to")] : [], command: protectedCommand };
}

export function protectRenderCommand(spec) {
  const render = analyzeRemotionRender(spec.command);
  if (!render) return spec.command;
  if (!spec.evidence_file || resolve(spec.cwd, render.output) !== resolve(spec.cwd, spec.evidence_file)) throw new Error("视频导出目标与预期产物不一致，已拒绝执行");
  for (const output of [render.output, ...render.secondaryOutputs]) {
    if (existsSync(resolve(spec.cwd, output))) throw new Error("批次产物已存在，请使用新目录，禁止覆盖旧批次");
  }
  return render.command;
}
