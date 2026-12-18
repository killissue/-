import { test } from "bun:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resourceSyncStatus } from "../runtime/resource-sync";
import { auditResources } from "../shared/resource-audit.mjs";

test("资源状态只核对当前页，缺失与空文件共用提示，错误与目录变动单独标记", async () => {
  const library = await mkdtemp(join(tmpdir(), "forma-res-"));
  try {
    const dir = join(library, "guides/design-assets");
    await mkdir(dir, {recursive: true});
    await writeFile(join(dir, "ok.wav"), new Uint8Array([1, 3]));
    await writeFile(join(dir, "empty.wav"), "");
    const resources = [
      { id: "ok", files: [{ ref: "/guides/design-assets/ok.wav" }] },
      { id: "empty", archive: "/guides/design-assets/empty.wav" },
      { id: "missing", poster: "/guides/design-assets/lost.png" },
      { id: "offpage", preview: "/guides/design-assets/lost.png" },
      { id: "external", preview: "https://example.org/test" },
      { id: "bad", guide: "/guides/%ff" },
    ];
    await writeFile(join(dir, "catalog.json"), JSON.stringify({resources}));
    const status = await resourceSyncStatus(library, ["ok", "empty", "missing", "bad", "gone", "external"]);
    assert.deepEqual(status.missing.sort(), ["empty", "missing"]);
    assert.deepEqual(status.unknown, ["bad", "gone"]);
    const paths: string[] = [];
    await auditResources(resources, async (path: string) => { paths.push(path); return "ok"; });
    assert.equal(paths.length, 4);
    assert.ok(paths.every(path => path.startsWith("/guides/")));
    await writeFile(join(dir, "lost.png"), "restored");
    assert.deepEqual(await resourceSyncStatus(library, ["missing"]), {missing: [], unknown: []});
  } finally {
    await rm(library, {recursive: true, force: true});
  }
});
