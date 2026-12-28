import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { BlobWriter, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";
import { testDir } from "../scripts/lib/test-work.mjs";
import { createApplication } from "../runtime/application";
import { PackManager, assertPackDownloadUrl } from "../runtime/pack-manager";
import { resourceSyncStatus } from "../runtime/resource-sync";
import { packCatalogSchema, packLogicalRef, parseLogicalPackRef } from "../shared/resource-pack";
import { parsePackRef } from "../shared/design-resources.mjs";

const root = resolve(import.meta.dir, "..");

function sha256(data: Uint8Array | string) {
  return createHash("sha256").update(data).digest("hex");
}

async function zipBytes(files: Record<string, Uint8Array | string>, extra?: { name: string; symlink?: boolean }[]) {
  const writer = new ZipWriter(new BlobWriter("application/zip"), { useWebWorkers: false });
  for (const [name, body] of Object.entries(files)) {
    const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
    await writer.add(name, new Uint8ArrayReader(bytes));
  }
  for (const item of extra ?? []) {
    await writer.add(item.name, new Uint8ArrayReader(new Uint8Array([1])), item.symlink ? { unixMode: 0o120777 } : undefined);
  }
  const blob = await writer.close();
  return new Uint8Array(await blob.arrayBuffer());
}

async function withServer(handler: (request: Request) => Response | Promise<Response>) {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: handler });
  return { server, url: `http://127.0.0.1:${server.port}` };
}

async function writeCatalog(library: string, packs: unknown[]) {
  await mkdir(resolve(library, "packs"), { recursive: true });
  await writeFile(resolve(library, "packs/catalog.json"), JSON.stringify({ format: "forma-pack-catalog@1", packs }));
}

test("pack manifest schema and logical refs stay compatible with local paths", () => {
  const parsed = packCatalogSchema.parse({
    format: "forma-pack-catalog@1",
    packs: [{
      pack_id: "tiny-sound", version: "1", kind: "sound", bytes: 4,
      sha256: "a".repeat(64), uri: "https://cdn.example/tiny-sound.zip",
      files: [{ path: "click.wav", bytes: 4, sha256: "b".repeat(64) }],
    }],
  });
  expect(parsed.packs).toHaveLength(1);
  expect(parsePackRef(packLogicalRef("tiny-sound", "1", "click.wav"))).toEqual({ pack_id: "tiny-sound", version: "1", asset: "click.wav" });
  expect(parseLogicalPackRef("pack:tiny-sound@1/../x")).toBeUndefined();
  expect(parsePackRef("/guides/design-assets/vcsl-wood/wood_click_mp.wav")).toBeUndefined();
  expect(() => packCatalogSchema.parse({ format: "forma-pack-catalog@1", packs: [{ pack_id: "x" }] })).toThrow();
});

test("remote pack URLs require HTTPS and optional allowed hosts", () => {
  expect(assertPackDownloadUrl("https://cdn.example/pack.zip").hostname).toBe("cdn.example");
  expect(assertPackDownloadUrl("http://127.0.0.1:9/pack.bin").hostname).toBe("127.0.0.1");
  expect(() => assertPackDownloadUrl("http://cdn.example/pack.zip")).toThrow("HTTPS");
  expect(() => assertPackDownloadUrl("https://evil.example/pack.zip", { allowedHosts: ["cdn.example"] })).toThrow("允许列表");
});

test("on-demand install verifies SHA-256 and commits atomically", async () => {
  const fixture = testDir("pack-install");
  const library = resolve(fixture, "library");
  const data = resolve(fixture, "data");
  const payload = new TextEncoder().encode("RIFF-tiny");
  const digest = sha256(payload);
  const { server, url } = await withServer(() => new Response(payload, { headers: { "content-length": String(payload.byteLength) } }));
  try {
    await writeCatalog(library, [{
      pack_id: "tiny-sound", version: "1", kind: "sound", bytes: payload.byteLength, sha256: digest,
      uri: url + "/tiny-sound.wav", resource_ids: ["tiny-sound"],
      files: [{ path: "click.wav", bytes: payload.byteLength, sha256: digest }],
    }]);
    const manager = new PackManager({ dataDir: data, catalogPath: resolve(library, "packs/catalog.json") });
    expect((await manager.status("tiny-sound")).state).toBe("available");
    const installed = await manager.ensure("tiny-sound", "1");
    expect(installed.state).toBe("installed");
    expect(await readFile(resolve(manager.cacheDir((await manager.find("tiny-sound"))!), "click.wav"), "utf8")).toBe("RIFF-tiny");
    expect((await manager.resolve(packLogicalRef("tiny-sound", "1", "click.wav"))).state).toBe("installed");
  } finally {
    server.stop(true);
  }
});

test("concurrent ensurePack calls share one download", async () => {
  const fixture = testDir("pack-singleflight");
  const library = resolve(fixture, "library");
  const data = resolve(fixture, "data");
  const payload = new TextEncoder().encode("same-bytes");
  const digest = sha256(payload);
  let hits = 0;
  const { server, url } = await withServer(async () => {
    hits += 1;
    await Bun.sleep(80);
    return new Response(payload);
  });
  try {
    await writeCatalog(library, [{
      pack_id: "tiny-model", version: "1", kind: "model", bytes: payload.byteLength, sha256: digest,
      uri: url + "/model.glb", files: [{ path: "model.glb", bytes: payload.byteLength, sha256: digest }],
    }]);
    const manager = new PackManager({ dataDir: data, catalogPath: resolve(library, "packs/catalog.json") });
    const [a, b] = await Promise.all([manager.ensure("tiny-model"), manager.ensure("tiny-model")]);
    expect(a.state).toBe("installed");
    expect(b.state).toBe("installed");
    expect(hits).toBe(1);
  } finally {
    server.stop(true);
  }
});

test("hash mismatch is rejected and leaves no installed cache", async () => {
  const fixture = testDir("pack-hash-mismatch");
  const library = resolve(fixture, "library");
  const data = resolve(fixture, "data");
  const payload = new TextEncoder().encode("good");
  const { server, url } = await withServer(() => new Response("evil"));
  try {
    await writeCatalog(library, [{
      pack_id: "tiny-image", version: "1", kind: "image", bytes: payload.byteLength, sha256: sha256(payload),
      uri: url + "/image.png", files: [{ path: "image.png", bytes: payload.byteLength, sha256: sha256(payload) }],
    }]);
    const manager = new PackManager({ dataDir: data, catalogPath: resolve(library, "packs/catalog.json") });
    await expect(manager.ensure("tiny-image")).rejects.toThrow("校验失败");
    expect((await manager.status("tiny-image")).state).toBe("available");
  } finally {
    server.stop(true);
  }
});

test("zip slip, symlink and oversize archives are rejected", async () => {
  const fixture = testDir("pack-zip-guards");
  const library = resolve(fixture, "library");
  const data = resolve(fixture, "data");

  const slip = await zipBytes({ "../escape.txt": "nope" });
  const linked = await zipBytes({ "ok.txt": "ok" }, [{ name: "link.txt", symlink: true }]);
  const huge = await zipBytes({ "big.txt": "0123456789abcdef" });

  const cases = [
    { id: "slip-pack", body: slip, files: [{ path: "escape.txt", bytes: 4, sha256: sha256("nope") }] },
    { id: "link-pack", body: linked, files: [{ path: "ok.txt", bytes: 2, sha256: sha256("ok") }, { path: "link.txt", bytes: 1, sha256: sha256(new Uint8Array([1])) }] },
    { id: "huge-pack", body: huge, files: [{ path: "big.txt", bytes: 16, sha256: sha256("0123456789abcdef") }] },
  ] as const;

  for (const item of cases) {
    const { server, url } = await withServer(() => new Response(item.body));
    try {
      await writeCatalog(library, [{
        pack_id: item.id, version: "1", kind: "guide", bytes: item.body.byteLength, sha256: sha256(item.body),
        uri: url + "/pack.zip", archive: true, files: item.files,
      }]);
      const manager = new PackManager({
        dataDir: data, catalogPath: resolve(library, "packs/catalog.json"),
        totalBytesLimit: item.id === "huge-pack" ? 8 : undefined,
      });
      await expect(manager.ensure(item.id)).rejects.toThrow();
      expect((await manager.status(item.id)).state).not.toBe("installed");
    } finally {
      server.stop(true);
    }
  }
});

test("offline missing files degrade to missing_pack metadata", async () => {
  const fixture = testDir("pack-offline");
  const library = resolve(fixture, "library");
  const data = resolve(fixture, "data");
  await mkdir(resolve(library, "guides/design-assets"), { recursive: true });
  await writeFile(resolve(library, "guides/design-assets/catalog.json"), JSON.stringify({
    resources: [{ id: "tiny-sound", files: [{ ref: "/guides/design-assets/tiny-sound/click.wav" }] }],
  }));
  await writeCatalog(library, [{
    pack_id: "tiny-sound", version: "1", kind: "sound", bytes: 12, sha256: "c".repeat(64),
    uri: "https://cdn.example/tiny-sound.wav", resource_ids: ["tiny-sound"],
    local_refs: ["/guides/design-assets/tiny-sound/click.wav"],
    files: [{ path: "click.wav", bytes: 12, sha256: "d".repeat(64) }],
  }]);
  const status = await resourceSyncStatus(library, ["tiny-sound"], { dataDir: data });
  expect(status.missing).toEqual(["tiny-sound"]);
  expect(status.missing_packs?.["tiny-sound"]).toMatchObject({
    pack_id: "tiny-sound", version: "1", bytes: 12, state: "available",
    download: { action: "ensurePack", pack_id: "tiny-sound", version: "1" },
  });
});

test("cache cleanup removes unreferenced packs and the action registry can install", async () => {
  const fixture = testDir("pack-actions");
  const library = resolve(fixture, "library");
  const data = resolve(fixture, "data");
  const payload = new TextEncoder().encode("cached");
  const digest = sha256(payload);
  const { server, url } = await withServer(() => new Response(payload));
  try {
    await mkdir(resolve(library, "guides/design-assets"), { recursive: true });
    await writeFile(resolve(library, "guides/design-assets/catalog.json"), JSON.stringify({ resources: [] }));
    await writeCatalog(library, [{
      pack_id: "tiny-sound", version: "1", kind: "sound", bytes: payload.byteLength, sha256: digest,
      uri: url + "/tiny-sound.wav", files: [{ path: "click.wav", bytes: payload.byteLength, sha256: digest }],
    }]);
    const app = await createApplication(root, data, false, { libraryDir: library });
    try {
      const listed = (await app.call("listResourcePacks", {})).data as { packs: { state: string }[] };
      expect(listed.packs[0]?.state).toBe("available");
      const installed = (await app.call("ensurePack", { pack_id: "tiny-sound", version: "1" })).data as { state: string };
      expect(installed.state).toBe("installed");
      await writeCatalog(library, []);
      const cleaned = (await app.call("cleanupResourcePacks", {})).data as { removed: string[] };
      expect(cleaned.removed.length).toBeGreaterThan(0);
      expect(((await app.call("listResourcePacks", {})).data as { packs: unknown[] }).packs).toEqual([]);
    } finally {
      app.reader.raw.close();
      app.raw.close();
    }
  } finally {
    server.stop(true);
  }
});
