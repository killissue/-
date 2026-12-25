import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";

test("reconcile removes retired Xiao Ya without deleting other capabilities or historical delivery", async () => {
  const root = resolve(import.meta.dir, "..");
  const data = mkdtempSync(resolve(tmpdir(), "director-retired-piper-"));
  let app: Awaited<ReturnType<typeof createApplication>> | undefined;
  const close = () => { const current = app; app = undefined; if (current) { current.reader.raw.close(); current.raw.close(); } };
  const call = async (name: string, args: unknown = {}) => (await app!.call(name, args)).data as any;
  try {
    app = await createApplication(root, data, false);
    const capability = { description: "测试配音", kind: "audio-synthesis", version: "1", repo_url: "", license: "", attribution: "",
      interfaces: [], inputs: "", outputs: "", checks: [], triggers: [], status: "registered-manual", notes: "" };
    await call("upsertCapability", { ...capability, slug: "piper-voice", name: "Piper 小雅普通话配音" });
    await call("upsertCapability", { ...capability, slug: "custom-voice", name: "其他音频工具" });
    const { id: project_id } = await call("createProject", { name: "历史配音", goal: "保留历史音频", script: "" });
    const { id: run_id } = await call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id, title: "历史配音交付" });
    await call("claimRun", { id: run_id, claimed_by: "验证" });
    await call("startRun", { id: run_id });
    const outputs = [{ label: "小雅旧配音", ref: "deliverables/existing-narration/voice.wav" }];
    await call("addRunBatch", { run_id, outputs });
    writeFileSync(resolve(data, "initialized.json"), "{}");
    writeFileSync(resolve(data, "capabilities-reconciled.json"), '{"version":3}');
    close();

    app = await createApplication(root, data);
    const { capabilities } = await call("listCapabilities");
    expect(capabilities.some((item: { slug: string }) => item.slug === "piper-voice")).toBe(false);
    expect(capabilities.some((item: { slug: string }) => item.slug === "custom-voice")).toBe(true);
    const { runs } = await call("listRuns", { run_id });
    expect(runs[0].batches[0].outputs).toEqual(outputs);
    expect(JSON.parse(readFileSync(resolve(data, "capabilities-reconciled.json"), "utf8")).version).toBe(4);
  } finally { close(); releaseTestDatabaseHandles(); rmSync(data, { recursive: true, force: true }); }
});
