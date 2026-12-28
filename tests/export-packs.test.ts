import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import { exportLibraryPacks } from "../runtime/pack-export";
import { PackManager } from "../runtime/pack-manager";
import { packCatalogSchema } from "../shared/resource-pack";
import { readFileSync } from "node:fs";

test("pack export writes content-addressed archives that PackManager can install", async () => {
  const fixture = testDir("pack-export");
  const library = resolve(fixture, "library");
  const asset = resolve(library, "guides/design-assets/tiny-sound");
  const out = resolve(fixture, "packs");
  const data = resolve(fixture, "data");
  await mkdir(asset, { recursive: true });
  const wav = new Uint8Array(70_000).fill(7);
  await writeFile(resolve(asset, "click.wav"), wav);
  await writeFile(resolve(asset, "notes.md"), "keep");
  await writeFile(resolve(asset, "preview.svg"), "<svg></svg>");

  const exported = await exportLibraryPacks({
    libraryDir: library, outDir: out, baseUrl: "https://cdn.example/packs", minBytes: 1024,
  });
  expect(exported.catalog.packs).toHaveLength(1);
  expect(packCatalogSchema.parse(exported.catalog).packs[0]?.pack_id).toBe("tiny-sound");
  expect(exported.skipped.some(item => item.path.endsWith("preview.svg"))).toBe(true);
  const pack = exported.catalog.packs[0]!;
  expect(pack.archive).toBe(true);
  expect(pack.uri).toBe(exported.archives[0]!.file);
  expect(pack.uri).not.toMatch(/^https?:/);
  expect(pack.files.map(file => file.path).sort()).toEqual(["click.wav", "notes.md"]);

  const archive = await Bun.file(resolve(out, exported.archives[0]!.file)).arrayBuffer();
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch: () => new Response(archive, { headers: { "content-length": String(archive.byteLength) } }),
  });
  try {
    await mkdir(resolve(library, "packs"), { recursive: true });
    await writeFile(resolve(library, "packs/catalog.json"), JSON.stringify({
      format: "forma-pack-catalog@1",
      packs: [{ ...pack, uri: `http://127.0.0.1:${server.port}/tiny-sound.zip` }],
    }));
    const manager = new PackManager({ dataDir: data, catalogPath: resolve(library, "packs/catalog.json"), allowLocalHttp: true });
    const installed = await manager.ensure("tiny-sound", "1");
    expect(installed.state).toBe("installed");
    expect((await manager.resolve("/guides/design-assets/tiny-sound/click.wav")).state).toBe("installed");
  } finally {
    server.stop(true);
  }
});

test("pack export skips local-only assets by default and honours --exclude", async () => {
  const fixture = testDir("pack-export-exclude");
  const library = resolve(fixture, "library");
  const publicAsset = resolve(library, "guides/design-assets/tiny-sound");
  const localAsset = resolve(library, "guides/design-assets/local-boris.airplane");
  const secretAsset = resolve(library, "guides/design-assets/secret-kit");
  const out = resolve(fixture, "packs");
  await mkdir(publicAsset, { recursive: true });
  await mkdir(localAsset, { recursive: true });
  await mkdir(secretAsset, { recursive: true });
  await writeFile(resolve(publicAsset, "click.wav"), new Uint8Array(2048).fill(7));
  await writeFile(resolve(publicAsset, "local-boris.glb"), new Uint8Array(2048).fill(3));
  await writeFile(resolve(localAsset, "model.glb"), new Uint8Array(2048).fill(9));
  await writeFile(resolve(secretAsset, "notes.md"), "private notes that are long enough ".repeat(80));

  const exported = await exportLibraryPacks({
    libraryDir: library, outDir: out, minBytes: 1024, exclude: ["secret-kit"],
  });
  expect(exported.catalog.packs.map(pack => pack.pack_id)).toEqual(["tiny-sound"]);
  expect(exported.catalog.packs[0]?.files.map(file => file.path)).toEqual(["click.wav"]);
  expect(exported.skipped.some(item => item.path.includes("local-boris.airplane"))).toBe(true);
  expect(exported.skipped.some(item => item.path.includes("local-boris.glb"))).toBe(true);
  expect(exported.skipped.some(item => item.path.includes("secret-kit"))).toBe(true);
});

test("publish-packs workflow refuses to overwrite an existing release", () => {
  const workflow = readFileSync(resolve(import.meta.dir, "../.github/workflows/publish-packs.yml"), "utf8");
  expect(workflow).toContain("gh release view");
  expect(workflow).toContain("already exists");
  expect(workflow).toContain("permissions:");
  expect(workflow).toContain("contents: write");
  expect(workflow).toContain("scripts/export-packs.ts --base-url");
  expect(workflow).not.toContain("--clobber");
});
