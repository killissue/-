import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import { exportLibraryPacks } from "../runtime/pack-export";
import { PackManager } from "../runtime/pack-manager";
import { packCatalogSchema } from "../shared/resource-pack";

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
  expect(pack.uri).toContain(exported.archives[0]!.file);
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
    const manager = new PackManager({ dataDir: data, catalogPath: resolve(library, "packs/catalog.json") });
    const installed = await manager.ensure("tiny-sound", "1");
    expect(installed.state).toBe("installed");
    expect((await manager.resolve("/guides/design-assets/tiny-sound/click.wav")).state).toBe("installed");
  } finally {
    server.stop(true);
  }
});
