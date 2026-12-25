import { lstatSync, mkdirSync, mkdtempSync, realpathSync, readdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const work = fileURLToPath(new URL("../../work", import.meta.url));
const marker = ".director-test-run.json";
const runPattern = /^test-run-[a-zA-Z0-9]{6}$/;
let run;

function directory(path) {
  return lstatSync(path, { throwIfNoEntry: false })?.isDirectory();
}

function owner(path) {
  const file = join(path, marker);
  if (!directory(path) || !lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
  let info;
  try { info = JSON.parse(readFileSync(file, "utf8")); } catch { return; }
  if (info?.version === 1 && info.name === basename(path) && Number.isSafeInteger(info.pid) && info.pid > 0) {
    return info.pid;
  }
}

function exited(pid) {
  try { process.kill(pid, 0); } catch (error) { return error.code === "ESRCH"; }
  return false;
}

// Remove the marker last so a locked SQLite file on Windows can be retried later.
function removeRun(path) {
  for (const file of readdirSync(path)) {
    if (file !== marker) rmSync(join(path, file), { recursive: true, force: true, maxRetries: 2 });
  }
  rmSync(join(path, marker));
  rmdirSync(path);
}

/** @param {string} label */
export function testDir(label) {
  if (!/^[a-z0-9-]+$/.test(label)) throw new Error("Invalid test directory label");
  if (!run) {
    mkdirSync(work, { recursive: true });
    if (!directory(work)) throw new Error("Expected a regular work directory");
    run = mkdtempSync(join(work, "test-run-"));
    const info = { version: 1, name: basename(run), pid: process.pid };
    writeFileSync(join(run, marker), JSON.stringify(info), { flag: "wx" });
    process.once("exit", finishTestRun);
  }
  return mkdtempSync(join(run, label + "-"));
}

// On Windows, unreachable Bun SQLite statements can keep WAL handles alive
// after both connections close. Run finalizers only at test teardown.
export function releaseTestDatabaseHandles() {
  if (process.platform === "win32") globalThis.Bun?.gc?.(true);
}

export function finishTestRun() {
  if (!run) return;
  process.off("exit", finishTestRun);
  releaseTestDatabaseHandles();
  try {
    if (directory(work) && owner(run) === process.pid) removeRun(run);
  } catch (error) {
    console.warn("Test cleanup deferred. Retry with npm run clean:tests.", error.message);
  } finally {
    run = undefined;
  }
}

export function ownsTestDirectory(target) {
  return !!run && directory(work) && owner(run) === process.pid && dirname(realpathSync(target)) === realpathSync(run);
}

export function cleanTestRuns(root = work, preview = false) {
  const runs = [];
  if (!directory(root)) return runs;
  for (const name of readdirSync(root)) {
    if (!runPattern.test(name)) continue;
    const path = join(root, name);
    const pid = owner(path);
    if (!pid || !exited(pid)) continue;
    if (!preview) removeRun(path);
    runs.push(name);
  }
  return runs;
}
