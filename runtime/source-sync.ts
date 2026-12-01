import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const cap = 32 * 1024 * 1024;
const rootNames = new Set([".gitignore", "AGENTS.md", "README.md", "LICENSE", "icon.webp", "package.json",
  "package-lock.json", "docs/调度检索和能力接通.md", "library/design-systems/registry.json", "bunfig.toml", "tsconfig.json", "tsconfig.base.json", "vite.config.ts",
  "Start-Director.ps1", "Stop-Director.ps1", "依赖管理.cmd", "停止导演台.cmd", "启动导演台.cmd",
  "开发验证.cmd", "更新接口快照.cmd", "清理缓存.cmd", "登记能力.cmd"]);
const allowedTrees = new Set(["client", "server", "runtime", "shared", "scripts", "drizzle", "tests", "integrations"]);
const excludedParts = /(^\.|^(?:dist|build|node_modules|venv|__pycache__|work|data|backups?|deliverables|exports?|outputs?|models?|cache|media|secrets?|credentials?|fixtures-private)$)/i;
const forbiddenBasename = /(?:^|[._-])(?:secrets?|credentials?|tokens?|passwords?|private-key|\.env)(?:[._-]|$)/i;
const extensions = /\.(?:ts|tsx|js|jsx|mjs|cjs|json|html|css|svg|sql|md|py|ps1|cmd|toml|txt|sh)$/i;

function sourcePath(path: string) {
  if (rootNames.has(path)) return true;
  const parts = path.split("/");
  const name = parts.at(-1)!;
  if (/[\\:\u0000-\u001f]/.test(path) || parts.some(part => !part || excludedParts.test(part)) || forbiddenBasename.test(name)) return false;
  if (parts[0] === "library") {
    // Built-in versioned system definitions, not imported resource packs or media.
    return /^library\/design-systems\/(?:core|recent-design)\/.*\.(?:md|json)$/.test(path);
  }
  return allowedTrees.has(parts[0]!) && extensions.test(name);
}

type Entry = { path: string; allowed: boolean };
function archiveSpecs(entries: Entry[], prefix = ""): string[] {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const name = entry.path.slice(prefix.length).split("/")[0]!;
    const group = groups.get(name) ?? [];
    group.push(entry);
    groups.set(name, group);
  }
  return [...groups].flatMap(([part, group]) => {
    const path = prefix + part;
    if (group.every(entry => entry.allowed)) return [path];
    if (!group.some(entry => entry.allowed)) return [];
    return archiveSpecs(group, path + "/");
  });
}

async function git(root: string, args: string[]) {
  // No inherited configuration that can redirect the repository or inject a pathspec mode.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("GIT_")));
  const result = await run("git", ["--literal-pathspecs", "-C", root, ...args], { encoding: "buffer", maxBuffer: cap, timeout: 20_000, windowsHide: true, env });
  return result.stdout;
}

export async function exportSourceSync(root: string) {
  let revision: string;
  try {
    const top = (await git(root, ["rev-parse", "--show-toplevel"])).toString().trim();
    if (!isAbsolute(top) || await realpath(top) !== await realpath(root)) throw new Error("not project root");
    revision = (await git(root, ["rev-parse", "--verify", "HEAD^{commit}"])).toString().trim();
    if (!/^[a-f0-9]{40,64}$/.test(revision)) throw new Error("not a commit");
  } catch {
    throw new Error("源码同步包需要从带有 Git 提交记录的导演台项目导出；解压安装版请从 GitHub 下载对应提交的源码。");
  }
  const tree = (await git(root, ["ls-tree", "-r", "-z", revision])).toString();
  const entries: Entry[] = tree.split("\0").filter(Boolean).map(line => {
    const tab = line.indexOf("\t");
    const path = line.slice(tab + 1);
    return { path, allowed: /^100(?:644|755) blob /.test(line) && sourcePath(path) };
  });
  const allowed = new Set(entries.filter(entry => entry.allowed).map(entry => entry.path));
  if (!["package.json", "runtime/server.ts", "client/index.html", "server/src/actions.ts"].every(path => allowed.has(path)))
    throw new Error("当前提交缺少导演台源码结构，未导出。");
  const specs = archiveSpecs(entries);
  if (specs.reduce((length, path) => length + path.length + 3, 0) > 25_000) throw new Error("源码文件列表超出同步包限制，未导出。");
  const archive = await git(root, ["-c", "core.attributesFile=" + (process.platform === "win32" ? "NUL" : "/dev/null"), "archive", "--format=zip", "--prefix=director-desk/", revision, "--", ...specs]);
  return { archive, filename: `director-source-${revision.slice(0, 12)}.zip` };
}
