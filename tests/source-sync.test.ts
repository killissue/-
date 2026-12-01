import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { exportSourceSync } from "../runtime/source-sync";

test("source sync archives the committed allowlist, never working files, data, or symlinks", async () => {
  if (spawnSync("git", ["--version"]).status !== 0) return;
  const root = mkdtempSync(resolve(import.meta.dir, "../work/sync-source-"));
  const write = (path: string, content = path) => {
    const target = resolve(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  const git = (...args: string[]) => {
    const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr || "git failed");
  };
  try {
    await expect(exportSourceSync(root)).rejects.toThrow("需要从带有 Git");
    git("init");
    const wanted = ["package.json", "runtime/server.ts", "client/index.html", "server/src/actions.ts",
      "runtime/local-query-scopes.ts", "library/design-systems/core/units/p/unit.json"];
    const excluded = ["data/app.db", "handover/export.json", "deliverables/movie.mp4", "library/import/config.json",
      "client/dist/out.js", "runtime/secrets.json", "server/src/.env", "runtime/private-key.ts", "runtime/models/check.json", "server/src/movie.mp4"];
    for (const path of [...wanted, ...excluded]) write(path, "committed:" + path);
    if (process.platform !== "win32") symlinkSync("server.ts", resolve(root, "runtime/link.ts"));
    git("add", ".");
    git("-c", "user.email=test@example.com", "-c", "user.name=Test", "commit", "-m", "fixture");
    write("runtime/server.ts", "changed and uncommitted");
    write("runtime/untracked.ts");
    const { filename, archive } = await exportSourceSync(root);
    expect(filename).toMatch(/^director-source-[a-f0-9]{12}\.zip$/);
    // Names are stored uncompressed in the ZIP directory, regardless of payload compression.
    for (const path of wanted) expect(archive.includes("director-desk/" + path)).toBe(true);
    for (const path of [...excluded, "runtime/link.ts", "runtime/untracked.ts"]) expect(archive.includes("director-desk/" + path)).toBe(false);
    expect(archive.includes("changed and uncommitted")).toBe(false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
