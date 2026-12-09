import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseDirectorArgs, parseActionInput } from "../scripts/director-args.mjs";
import { analyzeRemotionRender, protectRenderCommand } from "../scripts/render-command.mjs";

const root = resolve(import.meta.dir, "..");
const cli = resolve(root, "scripts/director.mjs");
async function nodeScript(file: string, args: string[], url: string) {
  const process = Bun.spawn(["node", file, ...args], { cwd: root, env: { ...globalThis.process.env, DIRECTOR_URL: url }, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([new Response(process.stdout).text(), new Response(process.stderr).text(), process.exited]);
  return { stdout, stderr, exitCode };
}

test("director rejects unknown, duplicate, conflicting and incomplete arguments before calling an action", () => {
  const invalid = [
    ["call", "clearLogs", "--dry-run"], ["call", "resetPreferences", "--json", "{}", "--dry-run"],
    ["call", "createProject", "--josn", "{}"], ["call", "createProject", "--json"],
    ["call", "createProject", "--json", "{}", "--args-file", "a.json"],
    ["context", "--run", "4", "extra"], ["context", "--run", "4", "--run", "5"],
    ["inbox", "--all", "--all"], ["actions", "--name", "getIndex", "--all"],
    ["backup", "--dry-run"], ["read", "//other-host/a"], ["read", "/\\other-host/a"],
  ];
  for (const args of invalid) expect(() => parseDirectorArgs(args)).toThrow();
  for (const value of ["0", "-1", "1.5", "1e3", "9007199254740992", ""]) expect(() => parseDirectorArgs(["context", "--run", value])).toThrow();
  for (const value of ["null", "[]", "true", '"text"']) expect(() => parseActionInput(value)).toThrow("JSON 对象");
  expect(parseDirectorArgs(["inbox", "--all", "--run", "4"])).toMatchObject({ runId: 4, all: true });
  expect(parseDirectorArgs(["call", "getIndex"])).toMatchObject({ action: "getIndex", input: {} });
});

test("director requests one named action schema and invalid CLI invocations perform no HTTP requests", async () => {
  const requests: { method: string; url: URL; body?: unknown }[] = [];
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
    const url = new URL(request.url);
    requests.push({ method: request.method, url, ...(request.method === "POST" ? { body: await request.json() } : {}) });
    return Response.json({ appId: "director-desk-local", actions: [{ name: url.searchParams.get("name"), request: { type: "object" }, response: { type: "object" } }] });
  } });
  try {
    for (const args of [["call", "clearLogs", "--dry-run"], ["call", "resetPreferences", "--json", "{}", "extra"], ["backup", "typo"]]) {
      const result = await nodeScript(cli, args, server.url.href);
      expect(result.exitCode).toBe(1);
      expect(JSON.parse(result.stderr).ok).toBe(false);
    }
    expect(requests).toHaveLength(0);
    const result = await nodeScript(cli, ["actions", "--name", "updateRunStep"], server.url.href);
    expect(result.exitCode).toBe(0);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.method).toBe("GET");
    expect(requests[0]!.url.pathname).toBe("/api/actions");
    expect(requests[0]!.url.searchParams.get("schema")).toBe("1");
    expect(requests[0]!.url.searchParams.get("name")).toBe("updateRunStep");
    expect(JSON.parse(result.stdout).actions).toHaveLength(1);
    expect(JSON.parse(result.stdout).actions[0]).toHaveProperty("response");
  } finally { server.stop(true); }
});

test("Remotion guard handles direct, npx, bunx and npm exec forms with interleaved options", () => {
  const render = ["render", "--codec", "h264", "src/index.ts", "Film", "new.mp4", "--crf=18"];
  const prefixes = [
    ["node", "C:/project/node_modules/@remotion/cli/remotion-cli.js"], ["remotion"], ["npx", "remotion"],
    ["npx", "--yes", "--package", "@remotion/cli", "remotion"], ["bunx", "remotion@4.0.543"],
    ["bun", "x", "remotion"], ["npm", "exec", "--", "remotion"],
    ["npm", "exec", "--package=@remotion/cli", "--", "remotion"], ["pnpm", "exec", "remotion"],
    ["node", "C:/npm/npm-cli.js", "exec", "--", "remotion"],
  ];
  for (const prefix of prefixes) {
    const parsed = analyzeRemotionRender([...prefix, ...render]);
    expect(parsed!.output).toBe("new.mp4");
    expect(parsed!.command.at(-1)).toBe("--overwrite=false");
  }
  expect(analyzeRemotionRender(["npx", "remotion", "render", "Film", "new.webm"])!.output).toBe("new.webm");
  expect(analyzeRemotionRender(["npx", "remotion", "render", "--output=new.mp4", "--muted", "Film"])!.output).toBe("new.mp4");
  expect(analyzeRemotionRender(["npx", "remotion", "render", "src/index.ts", "Film", "--output", "new.mp4"])!.output).toBe("new.mp4");
  expect(analyzeRemotionRender(["npx", "remotion", "render", "Film", "--output=new.mp4", "--separate-audio-to=new.wav"])!.secondaryOutputs).toEqual(["new.wav"]);
  expect(analyzeRemotionRender(["npx", "remotion", "render", "--", "src/index.ts", "Film", "new.mp4"])!.command).toEqual(["npx", "remotion", "render", "--overwrite=false", "--", "src/index.ts", "Film", "new.mp4"]);
  expect(analyzeRemotionRender(["node", "C:/project/remotion-project/build.mjs"])).toBeNull();
  expect(analyzeRemotionRender(["npx", "remotion", "studio"])).toBeNull();
  expect(analyzeRemotionRender(["node", "build.mjs"])).toBeNull();
});

test("Remotion guard refuses ambiguous/default/indirect outputs and any existing primary or secondary artifact", () => {
  const invalid = [
    ["npx", "remotion", "render", "Film"], ["npx", "remotion", "render", "src/index.ts", "Film"],
    ["npx", "remotion", "render", "--unknown", "value", "Film", "new.mp4"],
    ["npm", "exec", "remotion", "render", "Film", "new.mp4", "--codec=h264"],
    ["npm", "run", "render"], ["cmd.exe", "/c", "npx remotion render Film old.mp4"],
    ["npx", "-c", "remotion render Film old.mp4"], ["npx", "remotion", "render", "Film", "old.mp4", "--output=new.mp4"],
    ["npx", "remotion", "render", "Film", "new.mp4", "--overwrite=true"],
    ["npx", "remotion", "render", "Film", "--output=a.mp4", "--output=b.mp4"],
  ];
  for (const command of invalid) expect(() => analyzeRemotionRender(command)).toThrow("无法可靠判明");
  const cwd = mkdtempSync(resolve(root, "work/render-guard-tests-"));
  writeFileSync(resolve(cwd, "old.mp4"), "historical video");
  writeFileSync(resolve(cwd, "old.wav"), "historical audio");
  expect(() => protectRenderCommand({ cwd, evidence_file: "old.mp4", command: ["npx", "remotion", "render", "Film", "old.mp4"] })).toThrow("禁止覆盖");
  expect(() => protectRenderCommand({ cwd, evidence_file: "new.mp4", command: ["bunx", "remotion", "render", "Film", "new.mp4", "--separate-audio-to=old.wav"] })).toThrow("禁止覆盖");
  expect(() => protectRenderCommand({ cwd, evidence_file: "different.mp4", command: ["npx", "remotion", "render", "Film", "new.mp4"] })).toThrow("不一致");
  expect(readFileSync(resolve(cwd, "old.mp4"), "utf8")).toBe("historical video");
});

test("execute-goal validates rendering before progress writes and forwards overwrite=false for a new output", async () => {
  const cwd = mkdtempSync(resolve(root, "work/execute-guard-tests-"));
  const claimed_at = "2026-12-09T00:00:00.000Z";
  const updates: { status: string; evidence?: string; expected_claimed_at?: string }[] = [];
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
    const { args } = await request.json() as { args: { status: string; evidence?: string; expected_claimed_at?: string } };
    updates.push(args);
    return Response.json({ ok: true, data: { ok: true, claimed_at } });
  } });
  try {
    const specification = { run_id: 4, key: "render", tool: "Remotion", note: "实际执行测试命令", result: "测试产物已生成", cwd,
      command: ["npx", "remotion", "render", "Film", "old.mp4"], evidence_file: "old.mp4", evidence: "old.mp4" };
    const file = resolve(cwd, "operation.json");
    writeFileSync(resolve(cwd, "old.mp4"), "keep old");
    writeFileSync(file, JSON.stringify(specification));
    const blocked = await nodeScript(resolve(root, "scripts/execute-goal.mjs"), [file], server.url.href);
    expect(blocked.exitCode).toBe(1);
    expect(blocked.stderr).toContain("禁止覆盖");
    expect(updates).toHaveLength(0);
    expect(readFileSync(resolve(cwd, "old.mp4"), "utf8")).toBe("keep old");

    // .cjs: the scratch dir now lives inside the project, whose package.json sets "type": "module",
    // so a .js fixture using require() would be loaded as ESM and fail.
    const fakeCli = resolve(cwd, "remotion-cli.cjs");
    writeFileSync(fakeCli, 'const fs = require("node:fs"); if (!process.argv.includes("--overwrite=false")) process.exit(2); fs.writeFileSync(process.argv[4], "new artifact");');
    specification.command = ["node", fakeCli, "render", "Film", "new.gif", "--codec=h264"];
    specification.evidence_file = "new.gif";
    specification.evidence = "new.gif";
    writeFileSync(file, JSON.stringify(specification));
    const completed = await nodeScript(resolve(root, "scripts/execute-goal.mjs"), [file], server.url.href);
    expect(completed.exitCode).toBe(0);
    expect(updates.map(update => update.status)).toEqual(["running", "completed"]);
    expect(updates[1]!.evidence).toBe("new.gif");
    expect(updates[0]!.expected_claimed_at).toBeUndefined();
    expect(updates[1]!.expected_claimed_at).toBe(claimed_at);
    expect(readFileSync(resolve(cwd, "new.gif"), "utf8")).toBe("new artifact");
  } finally { server.stop(true); }
});

test("execute-goal rejects existing evidence before starting, and does not complete on empty or corrupt outputs", async () => {
  const cwd = mkdtempSync(resolve(root, "work/fresh-evidence-"));
  const updates: string[] = [];
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
    const { args } = await request.json() as { args: { status: string } };
    updates.push(args.status);
    return Response.json({ ok: true });
  } });
  const operation = resolve(cwd, "operation.json");
  const invoke = async (evidence_file: string, script: string) => {
    writeFileSync(operation, JSON.stringify({ run_id: 4, key: "make", tool: "Node", note: "执行", result: "完成",
      cwd, command: ["node", "-e", script], evidence_file }));
    return nodeScript(resolve(root, "scripts/execute-goal.mjs"), [operation], server.url.href);
  };
  try {
    writeFileSync(resolve(cwd, "old.txt"), "historic");
    const old = await invoke("old.txt", "");
    expect(old.exitCode).toBe(1);
    expect(old.stderr).toContain("执行前已存在");
    expect(updates).toEqual([]);
    expect(readFileSync(resolve(cwd, "old.txt"), "utf8")).toBe("historic");
    const empty = await invoke("empty.txt", "require('node:fs').writeFileSync('empty.txt','')");
    expect(empty.exitCode).toBe(1);
    expect(updates.splice(0)).toEqual(["running", "failed"]);
    const bad = await invoke("invalid.mp4", "require('node:fs').writeFileSync('invalid.mp4','not a video')");
    expect(bad.exitCode).toBe(1);
    expect(updates.splice(0)).toEqual(["running", "failed"]);
    const fresh = await invoke("new.txt", "require('node:fs').writeFileSync('new.txt','a new artifact')");
    expect(fresh.exitCode).toBe(0);
    expect(updates).toEqual(["running", "completed"]);
  } finally { server.stop(true); }
});
