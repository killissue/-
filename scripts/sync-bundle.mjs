// Package only the committed local main branch. Never fetch, merge or rewrite the worktree.
import { execFileSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
function createBundle([output, base, ...extra]) {
  if (!output?.endsWith(".bundle") || extra.length || (base !== undefined && !/^[0-9a-f]{7,64}$/i.test(base)))
    throw Error("用法：node scripts/sync-bundle.mjs work/forma.bundle [接收端已有的提交 SHA]");
  const file = resolve(output);
  if (existsSync(file)) throw Error("目标文件已存在，请使用新名称");
  const branch = "refs/heads/main";
  const head = git("rev-parse", "--verify", branch);
  const since = base && git("rev-parse", "--verify", base + "^{commit}");
  if (since === head) throw Error("接收端已是当前 main，无需更新");
  if (since && git("merge-base", since, head) !== since) throw Error("接收端提交不在当前 main 历史中，请检查版本");
  if (!since && git("rev-parse", "--is-shallow-repository") === "true") throw Error("请使用完整仓库生成全量包");
  mkdirSync(dirname(file), { recursive: true });
  const dir = mkdtempSync(resolve(dirname(file), ".forma-sync-"));
  try {
    const tmp = resolve(dir, "transfer.bundle");
    git("bundle", "create", tmp, ...(since ? [since + ".." + branch] : [branch]));
    git("bundle", "verify", tmp);
    if (git("bundle", "list-heads", tmp) !== head + " " + branch) throw Error("打包期间 main 已变化，请重试");
    linkSync(tmp, file);
    console.log(JSON.stringify({ file, head, base: since ?? null, commits: Number(git("rev-list", "--count", since ? since + ".." + head : head)) }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

try { createBundle(process.argv.slice(2)); }
catch (error) { console.error(error.stderr?.trim() || error.message); process.exitCode = 1; }
