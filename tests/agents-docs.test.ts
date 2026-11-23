// AGENTS.md 与详解文档必须和实际一致（借鉴 cursor/plugins 的 agent-compatibility：核对文档描述与现实）。
// 反引号里的驼峰名必须是真实动作（任务包字段名列在 FIELDS）；链接、node 脚本、.cmd 文件和仓库内路径必须存在。
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Actions } from "../server/src/actions";

const root = resolve(import.meta.dir, "..");
const FILES = ["AGENTS.md", "docs/AI工作规则详解.md", "docs/AGENTS候选规则.md"];
// 文档里会提到、但不是动作名的驼峰词：任务包字段
const FIELDS = new Set(["designStack", "designSystem", "designContracts", "knownFailures", "colorSchemes"]);
const ROOTS = ["scripts/", "tests/", "docs/", "library/", "server/", "shared/", "client/", "drizzle/", "runtime/"];

for (const file of FILES) {
  test(`${file} only mentions actions, scripts, links and paths that exist`, () => {
    const full = resolve(root, file);
    expect(existsSync(full)).toBe(true);
    const text = readFileSync(full, "utf8");
    const actions = new Set(Object.keys(Actions));
    const code = [...text.matchAll(/`([^`\n]+)`/g)].map(match => match[1]!);
    const unknownActions = [...new Set(code.filter(token => /^[a-z]+[A-Z][A-Za-z0-9]*$/.test(token)))].filter(token => !actions.has(token) && !FIELDS.has(token));
    const links = [...text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)].map(match => match[1]!).filter(link => !/^[a-z]+:/.test(link));
    const missingLinks = links.filter(link => !existsSync(resolve(dirname(full), decodeURI(link))));
    const scripts = [...text.matchAll(/node ((?:scripts|tests)\/[\w.-]+)/g)].map(match => match[1]!);
    const cmds = code.filter(token => token.endsWith(".cmd"));
    const paths = code.filter(token => ROOTS.some(prefix => token.startsWith(prefix)) && !/\s/.test(token))
      .map(token => token.split(/[*<]/)[0]!).filter(Boolean);
    const missingFiles = [...scripts, ...cmds, ...paths].filter(path => !existsSync(resolve(root, path)));
    expect({ unknownActions, missingLinks, missingFiles }).toEqual({ unknownActions: [], missingLinks: [], missingFiles: [] });
  });
}

test("AGENTS.md stays short; details belong in the companion document", () => {
  const lines = readFileSync(resolve(root, "AGENTS.md"), "utf8").split("\n").length;
  expect(lines).toBeLessThanOrEqual(90);
  const headings = readFileSync(resolve(root, "AGENTS.md"), "utf8").split("\n").filter(line => line.startsWith("## "));
  expect(new Set(headings).size).toBe(headings.length);
});
