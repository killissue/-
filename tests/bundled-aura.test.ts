import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { registeredSkillKind } from "../shared/skill-kind";
import { removeTestDirectory } from "./fixtures/remove-test-directory";

const root = resolve(import.meta.dir, "..");
test("Aura is available to existing installations as a tool, without duplication or resurrection", async () => {
  const dir = testDir("aura-capability");
  writeFileSync(resolve(dir, "initialized.json"), "{}");
  let app = await createApplication(root, dir);
  const find = async () => ((await app.call("listCapabilities", { query: "aura-clash-ui" })).data as {
    capabilities: { id: number; slug: string; kind: string; status: string }[];
  }).capabilities.filter(capability => capability.slug === "aura-clash-ui");
  const close = () => { app.reader.raw.close(); app.raw.close(); };
  try {
    const records = await find();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ kind: "graphics-library", status: "registered-manual" });
    expect(registeredSkillKind(records[0]!.kind)).toBeUndefined();
    const marker = resolve(dir, "capability-aura-clash-ui-v1.json");
    expect(existsSync(marker)).toBe(true);
    close();
    rmSync(marker);
    app = await createApplication(root, dir);
    expect(await find()).toEqual(records);
    await app.call("deleteCapability", { id: records[0]!.id });
    close();
    app = await createApplication(root, dir);
    expect(await find()).toEqual([]);
  } finally { close(); await removeTestDirectory(dir); }
});
