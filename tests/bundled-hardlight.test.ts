import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installBundledHardlight } from "../runtime/bundled-hardlight";

const repo = fileURLToPath(new URL("../", import.meta.url));
const marker = "capability-hardlight-news-v1.json";

test("bundled Hardlight is installed once, is a capability, and can be deliberately removed", async () => {
  const dir = mkdtempSync(resolve(tmpdir(), "hardlight-test-"));
  let entries: Array<{slug: string; kind?: string; version?: string}> = [];
  const call = async (name: string, arg: unknown) => {
    if (name === "listCapabilities") return { data: { capabilities: entries } };
    expect(name).toBe("upsertCapability");
    entries.push(arg as typeof entries[number]);
    return { data: { id: 99 } };
  };
  try {
    await installBundledHardlight(repo, dir, call);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ slug: "hardlight-news", kind: "motion-compositor", version: "0.3.1" });
    expect(existsSync(resolve(dir, marker))).toBe(true);
    await installBundledHardlight(repo, dir, call);
    expect(entries).toHaveLength(1);
    entries = [];
    await installBundledHardlight(repo, dir, call);
    expect(entries).toHaveLength(0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("bundled Hardlight preserves existing records and does not install an incomplete bundle", async () => {
  const dir = mkdtempSync(resolve(tmpdir(), "hardlight-test-"));
  let calls = 0;
  const call = async (name: string) => {
    calls++;
    expect(name).toBe("listCapabilities");
    return { data: { capabilities: [{slug: "hardlight-news", version: "my-version"}] } };
  };
  try {
    await installBundledHardlight(dir, dir, call);
    expect(calls).toBe(0);
    expect(existsSync(resolve(dir, marker))).toBe(false);
    await installBundledHardlight(repo, dir, call);
    expect(calls).toBe(1);
    expect(existsSync(resolve(dir, marker))).toBe(true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
