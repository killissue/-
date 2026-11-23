import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { parseDirectorArgs } from "../scripts/director-args.mjs";

const root = resolve(import.meta.dir, "..");
const cli = resolve(root, "scripts/director.mjs");

async function runCli(args: string[], url: string) {
  const child = Bun.spawn(["node", cli, ...args], {
    cwd: root, env: { ...process.env, DIRECTOR_URL: url }, stdout: "pipe", stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

test("lesson CLI parses a directory, filtered pages and one detail without losing search text", () => {
  expect(parseDirectorArgs(["lessons"])).toEqual({ command: "lessons", lessonSearch: { query: "", limit: 8, offset: 0 } });
  expect(parseDirectorArgs(["lessons", "--offset", "12", "--query", "  工具 + 插件 / 选择  ", "--limit", "50", "--status", "verified"]))
    .toEqual({ command: "lessons", lessonSearch: { query: "工具 + 插件 / 选择", status: "verified", limit: 50, offset: 12 } });
  expect(parseDirectorArgs(["lessons", "--query", "  \t  "])).toMatchObject({ lessonSearch: { query: "" } });
  expect(parseDirectorArgs(["lessons", "--query", `  ${"兔".repeat(500)}  `])?.lessonSearch?.query).toHaveLength(500);
  expect(parseDirectorArgs(["lessons", "--offset", "9007199254740991"])).toMatchObject({ lessonSearch: { offset: Number.MAX_SAFE_INTEGER } });
  for (const status of ["candidate", "verified", "failed"]) expect(parseDirectorArgs(["lessons", "--status", status])).toMatchObject({ lessonSearch: { status } });
  expect(parseDirectorArgs(["lessons", "--id", "9007199254740991"])).toEqual({ command: "lessons", lessonId: Number.MAX_SAFE_INTEGER });
});

test("lesson CLI rejects incomplete, duplicate, unknown, conflicting and out-of-range arguments", () => {
  for (const option of ["--id", "--query", "--status", "--limit", "--offset"]) {
    expect(() => parseDirectorArgs(["lessons", option])).toThrow("缺少参数值");
    expect(() => parseDirectorArgs(["lessons", option, "--limit", "8"])).toThrow();
    const value = option === "--status" ? "candidate" : option === "--query" ? "text" : "1";
    expect(() => parseDirectorArgs(["lessons", option, value, option, value])).toThrow("重复参数");
  }
  for (const args of [
    ["--id", "1", "--query", ""], ["--limit", "8", "--id", "1"],
    ["--id", "1", "--offset", "0"], ["--id", "1", "--status", "verified"],
    ["--all"], ["--dry-run"], ["--query=text"], ["text"], ["--query", "term", "extra"],
    ["--status", "all"], ["--status", "Verified"], ["--status", ""], ["--status", " verified "],
    ["--query", "a".repeat(501)], ["--query", "😀".repeat(251)],
  ]) expect(() => parseDirectorArgs(["lessons", ...args])).toThrow();
  for (const value of ["0", "-1", "51", "1.5", "1e1", "+1", "NaN", "Infinity", "", " 1 ", "9007199254740992"]) {
    expect(() => parseDirectorArgs(["lessons", "--limit", value])).toThrow();
  }
  for (const option of ["--id", "--offset"]) {
    for (const value of ["-1", "1.5", "1e3", "+1", "", "9007199254740992"]) expect(() => parseDirectorArgs(["lessons", option, value])).toThrow();
  }
  expect(() => parseDirectorArgs(["lessons", "--id", "0"])).toThrow();
});

test("lesson CLI forwards read-only JSON actions unchanged and refuses invalid options before HTTP", async () => {
  const requests: { path: string; method: string; action: string; args: Record<string, unknown> }[] = [];
  const searchResult = { query: "工具 + 插件", query_terms: ["工具", "插件"], matching: "all", matching_note: "fixture", total: 2,
    limit: 2, offset: 1, has_more: true, next_offset: 3, counts: { candidate: 1, verified: 1, failed: 0 }, counts_scope: "fixture", lessons: [{ id: 7, rule: "读取摘要" }] };
  const detailResult = { lesson: { id: 7, rule: "完整经验", why: "证据范围", check: "复核", status: "verified", triggers: ["工具"], fail_reason: "" } };
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
    const body = await request.json() as { action: string; args: Record<string, unknown> };
    requests.push({ path: new URL(request.url).pathname, method: request.method, ...body });
    if (body.action === "getLesson" && body.args.id === 999) return Response.json({ ok: false, error: "经验 #999 不存在" }, { status: 404 });
    return Response.json({ ok: true, data: body.action === "getLesson" ? detailResult : searchResult });
  } });
  try {
    for (const args of [
      ["--id", "7", "--query", ""], ["--query"], ["--limit", "51"], ["--offset", "9007199254740992"],
      ["--status", "all"], ["--query", "a".repeat(501)], ["--limit", "8", "--limit", "8"], ["--dry-run"],
    ]) {
      const invalid = await runCli(["lessons", ...args], server.url.href);
      expect(invalid.exitCode).toBe(1);
      expect(JSON.parse(invalid.stderr).ok).toBe(false);
      expect(invalid.stdout).toBe("");
    }
    expect(requests).toHaveLength(0);
    const search = await runCli(["lessons", "--query", "  工具 + 插件  ", "--status", "verified", "--limit", "2", "--offset", "1"], server.url.href);
    expect(search.exitCode).toBe(0);
    expect(search.stderr).toBe("");
    expect(JSON.parse(search.stdout)).toEqual(searchResult);
    expect(requests[0]).toEqual({ path: "/actions", method: "POST", action: "searchLessons", args: { query: "工具 + 插件", status: "verified", limit: 2, offset: 1 } });
    const detail = await runCli(["lessons", "--id", "7"], server.url.href);
    expect(detail.exitCode).toBe(0);
    expect(JSON.parse(detail.stdout)).toEqual(detailResult);
    expect(requests[1]).toEqual({ path: "/actions", method: "POST", action: "getLesson", args: { id: 7 } });
    const directory = await runCli(["lessons"], server.url.href);
    expect(directory.exitCode).toBe(0);
    expect(requests[2]).toEqual({ path: "/actions", method: "POST", action: "searchLessons", args: { query: "", limit: 8, offset: 0 } });
    const missing = await runCli(["lessons", "--id", "999"], server.url.href);
    expect(missing.exitCode).toBe(1);
    expect(JSON.parse(missing.stderr).error).toBe("经验 #999 不存在");
    expect(requests).toHaveLength(4);
    expect(requests.every(item => item.action === "searchLessons" || item.action === "getLesson")).toBe(true);
  } finally { server.stop(true); }
});
