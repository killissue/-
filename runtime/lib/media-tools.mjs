import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
const windows = process.platform === "win32";
const suffix = windows ? ".exe" : "";

function executable(path) {
  if (typeof path !== "string" || !path) return false;
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, windows ? constants.F_OK : constants.X_OK);
    return true;
  } catch { return false; }
}

function fromPath(names) {
  // Ignore relative/empty entries: neither a project directory nor a media
  // asset directory should accidentally take precedence over installed tools.
  for (const entry of (process.env.PATH ?? process.env.Path ?? "").split(delimiter)) {
    const directory = entry.trim().replace(/^"(.*)"$/, "$1");
    if (!isAbsolute(directory)) continue;
    for (const name of names) {
      const path = resolve(directory, name + suffix);
      if (executable(path)) return path;
    }
  }
}

function explicit(variable) {
  const configured = process.env[variable]?.trim();
  if (!configured) return undefined;
  const path = isAbsolute(configured) ? configured
    : /^[a-z0-9_.-]+$/i.test(configured) ? fromPath([windows ? configured.replace(/\.exe$/i, "") : configured]) : undefined;
  if (!path || !executable(path)) throw new Error(`${variable} 指向的本机程序无法执行：${configured}`);
  return path;
}

/** @param {"ffmpeg"|"ffprobe"} name @param {string} [root] */
export function mediaTool(name, root = projectRoot) {
  if (name !== "ffmpeg" && name !== "ffprobe") throw new Error("未知媒体工具");
  const variable = `DIRECTOR_${name.toUpperCase()}`;
  const binary = name === "ffmpeg" ? `ffmpeg-static/ffmpeg${suffix}`
    : `ffprobe-static/bin/${process.platform}/${process.arch}/ffprobe${suffix}`;
  const path = explicit(variable)
    ?? [resolve(root, "work/tools/media", name + suffix), resolve(root, "integrations/media/node_modules", binary)].find(executable)
    ?? fromPath([name]);
  if (!path) throw new Error(`缺少本机 ${name}；可配置 ${variable}，或运行 PowerShell ./scripts/dependencies.ps1 -Install -Scope Media`);
  return path;
}

/** Resolve a local Node executable from an absolute PATH entry, not cwd. */
export function renderNode() {
  const path=explicit("DIRECTOR_NODE")??fromPath(["node"]);
  if(!path)throw Error("找不到本机 Node.js；Windows 影棚视频捕获需要 Node.js，可配置 DIRECTOR_NODE。");
  return path;
}

/** Return only a local browser; do not trigger a browser download during export. */
export function renderBrowser(extra = []) {
  const appDirs = windows
    ? [process.env["PROGRAMFILES(X86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean) : [];
  const candidates = windows ? appDirs.flatMap(base => [
    resolve(base, "Microsoft/Edge/Application/msedge.exe"),
    resolve(base, "Google/Chrome/Application/chrome.exe"),
    resolve(base, "Chromium/Application/chrome.exe"),
  ]) : process.platform === "darwin" ? [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ] : [];
  const path = explicit("DIRECTOR_DEBUG_BROWSER")
    ?? [...candidates, ...extra].find(executable)
    ?? fromPath(windows ? ["msedge", "chrome", "chromium"]
      : ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "microsoft-edge", "chrome-headless-shell"]);
  if (!path) throw new Error("找不到本机 Chrome、Edge 或 Chromium；请安装浏览器，或设置 DIRECTOR_DEBUG_BROWSER 为可执行文件的绝对路径");
  return path;
}
