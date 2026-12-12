import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { cleanTestRuns, testDir } from "../scripts/lib/test-work.mjs";

test("fixtures are isolated per process and normal exit removes only that run", () => {
  const local = testDir("local");
  expect(() => testDir("../escape")).toThrow();
  const child = spawnSync(process.execPath, ["-e",
    'import { testDir } from "./scripts/lib/test-work.mjs"; console.log(testDir("child"));'
  ], { cwd: join(import.meta.dir, ".."), encoding: "utf8" });
  expect(child.status).toBe(0);
  const other = dirname(child.stdout.trim());
  expect(other).not.toBe(dirname(local));
  expect(existsSync(other)).toBe(false);
  expect(existsSync(local)).toBe(true);
});

test("preview and cleanup only select marked runs of exited owners, preserving links and active work", () => {
  const root = testDir("cleanup");
  const dead = spawnSync(process.execPath, ["-e", "process.exit(0)"]).pid;
  function fixture(name: string, pid: number, recorded = name) {
    const path = join(root, name);
    mkdirSync(path);
    writeFileSync(join(path, ".director-test-run.json"), JSON.stringify({ version: 1, name: recorded, pid }));
    return path;
  }
  const stale = fixture("test-run-abc123", dead);
  const user = fixture("stage-abc123", dead);
  fixture("test-run-abc456", process.pid);
  fixture("test-run-abc789", dead, "another");
  mkdirSync(join(root, "test-run-000000"));
  mkdirSync(join(root, "project-123456"));
  const link = process.platform === "win32" ? "junction" : "dir";
  symlinkSync(user, join(stale, "outside"), link);
  symlinkSync(user, join(root, "test-run-123456"), link);
  const before = readdirSync(root).sort();
  expect(cleanTestRuns(root, true)).toEqual(["test-run-abc123"]);
  expect(readdirSync(root).sort()).toEqual(before);
  expect(cleanTestRuns(root)).toEqual(["test-run-abc123"]);
  expect(readdirSync(root).sort()).toEqual(before.filter(name => name !== "test-run-abc123"));
  expect(existsSync(join(user, ".director-test-run.json"))).toBe(true);
  expect(cleanTestRuns(root)).toEqual([]);
});
