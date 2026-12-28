import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { BlobWriter, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";
import { testDir } from "../scripts/lib/test-work.mjs";
import { createApplication } from "../runtime/application";
import { PackManager, assertPackDownloadUrl } from "../runtime/pack-manager";
import { fetchPackArchive, isBlockedPackAddress } from "../runtime/pack-download";
import { defaultPackBaseUrl, resolvePackDownloadUrl, resolvePackDistribution } from "../runtime/pack-distribution";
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
  expect(packCatalogSchema.parse({
    format: "forma-pack-catalog@1",
    packs: [{
      pack_id: "tiny-sound", version: "1", kind: "sound", bytes: 4,
      sha256: "a".repeat(64), uri: "tiny-sound@aaaaaaaaaaaa.zip",
      files: [{ path: "click.wav", bytes: 4, sha256: "b".repeat(64) }],
    }],
  }).packs[0]?.uri).toBe("tiny-sound@aaaaaaaaaaaa.zip");
  expect(parsePackRef(packLogicalRef("tiny-sound", "1", "click.wav"))).toEqual({ pack_id: "tiny-sound", version: "1", asset: "click.wav" });
  expect(parseLogicalPackRef("pack:tiny-sound@1/../x")).toBeUndefined();
  expect(parsePackRef("/guides/design-assets/vcsl-wood/wood_click_mp.wav")).toBeUndefined();
  expect(() => packCatalogSchema.parse({ format: "forma-pack-catalog@1", packs: [{ pack_id: "x" }] })).toThrow();
});

test("remote pack URLs require HTTPS and the default GitHub allowlist", () => {
  expect(assertPackDownloadUrl("https://github.com/killissue/forma/releases/download/packs-v1/pack.zip").hostname).toBe("github.com");
  expect(assertPackDownloadUrl("https://objects.githubusercontent.com/pack.zip").hostname).toBe("objects.githubusercontent.com");
  expect(assertPackDownloadUrl("https://release-assets.githubusercontent.com/pack.zip").hostname).toBe("release-assets.githubusercontent.com");
  expect(assertPackDownloadUrl("http://127.0.0.1:9/pack.bin", { allowLocalHttp: true }).hostname).toBe("127.0.0.1");
  expect(() => assertPackDownloadUrl("http://127.0.0.1:9/pack.bin")).toThrow("回环");
  expect(() => assertPackDownloadUrl("http://cdn.example/pack.zip")).toThrow("HTTPS");
  expect(() => assertPackDownloadUrl("https://evil.example/pack.zip")).toThrow("允许列表");
  expect(() => assertPackDownloadUrl("https://169.254.169.254/latest")).toThrow();
  expect(isBlockedPackAddress("10.0.0.8")).toBe(true);
  expect(isBlockedPackAddress("192.168.1.1")).toBe(true);
  expect(isBlockedPackAddress("127.0.0.1")).toBe(true);
  expect(isBlockedPackAddress("8.8.8.8")).toBe(false);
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
    const manager = new PackManager({ dataDir: data, catalogPath: resolve(library, "packs/catalog.json"), allowLocalHttp: true });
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
    const manager = new PackManager({ dataDir: data, catalogPath: resolve(library, "packs/catalog.json"), allowLocalHttp: true });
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
    const manager = new PackManager({ dataDir: data, catalogPath: resolve(library, "packs/catalog.json"), allowLocalHttp: true });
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
        allowLocalHttp: true,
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
    process.env["FORMA_PACK_ALLOW_LOCAL"] = "1";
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
      delete process.env["FORMA_PACK_ALLOW_LOCAL"];
    }
  } finally {
    server.stop(true);
  }
});

test("FORMA_PACK_BASE_URL resolves relative catalog archives without baking in a domain", async () => {
  const fixture = testDir("pack-base-url");
  const library = resolve(fixture, "library");
  const data = resolve(fixture, "data");
  const payload = new TextEncoder().encode("RIFF-base");
  const digest = sha256(payload);
  const { server, url } = await withServer(() => new Response(payload, { headers: { "content-length": String(payload.byteLength) } }));
  const previous = process.env["FORMA_PACK_BASE_URL"];
  process.env["FORMA_PACK_BASE_URL"] = url + "/";
  try {
    expect(defaultPackBaseUrl()).toBe("https://github.com/killissue/forma/releases/download/packs-v1/");
    expect(resolvePackDownloadUrl("tiny-sound.wav", url + "/")).toBe(url + "/tiny-sound.wav");
    expect((await resolvePackDistribution({ dataDir: data })).source).toBe("env");
    await writeCatalog(library, [{
      pack_id: "tiny-sound", version: "1", kind: "sound", bytes: payload.byteLength, sha256: digest,
      uri: "tiny-sound.wav", files: [{ path: "click.wav", bytes: payload.byteLength, sha256: digest }],
    }]);
    const manager = new PackManager({ dataDir: data, catalogPath: resolve(library, "packs/catalog.json"), allowLocalHttp: true });
    const installed = await manager.ensure("tiny-sound", "1");
    expect(installed.state).toBe("installed");
    expect(await readFile(resolve(manager.cacheDir((await manager.find("tiny-sound"))!), "click.wav"), "utf8")).toBe("RIFF-base");
  } finally {
    if (previous === undefined) delete process.env["FORMA_PACK_BASE_URL"];
    else process.env["FORMA_PACK_BASE_URL"] = previous;
    server.stop(true);
  }
});

test("GitHub Releases redirects stay on the allowlist and strip private headers across hosts", async () => {
  const seen: { url: string; authorization: string | null }[] = [];
  const lookupImpl = async (hostname: string) => {
    if (hostname === "github.com" || hostname.endsWith("githubusercontent.com")) return ["8.8.8.8"];
    if (hostname === "evil.example") return ["1.2.3.4"];
    return ["8.8.8.8"];
  };
  const fetchImpl = async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    seen.push({ url, authorization: headers.get("authorization") });
    if (url.startsWith("https://github.com/")) {
      return new Response(null, { status: 302, headers: { location: "https://objects.githubusercontent.com/pack.zip" } });
    }
    if (url.startsWith("https://objects.githubusercontent.com/")) {
      return new Response("ok", { status: 200 });
    }
    return new Response("nope", { status: 404 });
  };
  const response = await fetchPackArchive("https://github.com/killissue/forma/releases/download/packs-v1/pack.zip", {
    fetchImpl, lookupImpl, headers: { Authorization: "Bearer secret", Accept: "application/zip" },
  });
  expect(await response.text()).toBe("ok");
  expect(seen[0]?.authorization).toBe("Bearer secret");
  expect(seen[1]?.url).toContain("objects.githubusercontent.com");
  expect(seen[1]?.authorization).toBeNull();

  await expect(fetchPackArchive("https://github.com/killissue/forma/releases/download/packs-v1/pack.zip", {
    lookupImpl,
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://evil.example/pack.zip" } }),
  })).rejects.toThrow("允许列表");

  await expect(fetchPackArchive("https://github.com/killissue/forma/releases/download/packs-v1/pack.zip", {
    lookupImpl,
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: "http://objects.githubusercontent.com/pack.zip" } }),
  })).rejects.toThrow("HTTPS");

  await expect(fetchPackArchive("https://github.com/killissue/forma/releases/download/packs-v1/pack.zip", {
    lookupImpl,
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://169.254.169.254/latest/meta-data" } }),
  })).rejects.toThrow();
});

test("local zip import verifies SHA-256 and reuses archive guards", async () => {
  const fixture = testDir("pack-local-import");
  const library = resolve(fixture, "library");
  const data = resolve(fixture, "data");
  const files = { "click.wav": new TextEncoder().encode("RIFF-local") };
  const archive = await zipBytes(files);
  const digest = sha256(archive);
  await mkdir(resolve(library, "guides/design-assets"), { recursive: true });
  await writeFile(resolve(library, "guides/design-assets/catalog.json"), JSON.stringify({ resources: [] }));
  await writeCatalog(library, [{
    pack_id: "tiny-sound", version: "1", kind: "sound", bytes: archive.byteLength, sha256: digest,
    uri: "local", archive: true,
    files: [{ path: "click.wav", bytes: files["click.wav"].byteLength, sha256: sha256(files["click.wav"]) }],
  }]);
  const manager = new PackManager({ dataDir: data, catalogPath: resolve(library, "packs/catalog.json") });
  await expect(manager.ensure("tiny-sound")).rejects.toThrow("本地 zip");
  const installed = await manager.importArchive("tiny-sound", archive, "1");
  expect(installed.state).toBe("installed");

  const slip = await zipBytes({ "../escape.txt": "nope" });
  await writeCatalog(library, [{
    pack_id: "slip-pack", version: "1", kind: "guide", bytes: slip.byteLength, sha256: sha256(slip),
    uri: "local", archive: true, files: [{ path: "escape.txt", bytes: 4, sha256: sha256("nope") }],
  }]);
  await expect(manager.importArchive("slip-pack", slip, "1")).rejects.toThrow();

  const app = await createApplication(root, data, false, { libraryDir: library });
  try {
    await writeCatalog(library, [{
      pack_id: "tiny-sound", version: "1", kind: "sound", bytes: archive.byteLength, sha256: digest,
      uri: "local", archive: true,
      files: [{ path: "click.wav", bytes: files["click.wav"].byteLength, sha256: sha256(files["click.wav"]) }],
    }]);
    const imported = (await app.call("importPack", {
      pack_id: "tiny-sound", version: "1", archive_base64: Buffer.from(archive).toString("base64"),
    })).data as { state: string };
    expect(imported.state).toBe("installed");
    const distribution = (await app.call("getPackDistribution", {})).data as { packs: { local_only: boolean; hint?: string }[] };
    expect(distribution.packs[0]?.local_only).toBe(true);
    expect(distribution.packs[0]?.hint).toContain("本地 zip");
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});

test("checked-in packs-v1 catalog matches the published release and packed binaries stay off git", async () => {
  const bytes = await readFile(resolve(root, "library/packs/catalog.json"));
  expect(bytes.byteLength).toBe(224977);
  expect(sha256(bytes)).toBe("41c950e5981c7cc36097c95f9f99b2e95d8a2559625384403dc0aa6d9170fda1");
  const catalog = packCatalogSchema.parse(JSON.parse(bytes.toString("utf8")));
  expect(catalog.packs).toHaveLength(254);
  expect(catalog.packs.filter(pack => pack.kind === "image")).toHaveLength(244);
  expect(catalog.packs.filter(pack => pack.kind === "sound")).toHaveLength(10);
  for (const pack of catalog.packs) {
    expect(pack.uri).toMatch(/^[A-Za-z0-9._-]+@[a-f0-9]{12}\.zip$/);
    expect(pack.uri).not.toMatch(/^https?:/);
    expect(pack.uri.includes("killissue/-")).toBe(false);
  }
  const tracked = new Set(execFileSync("git", ["ls-files", "-z", "--", "library"], { cwd: root, encoding: "utf8" }).split("\0"));
  const binary = /\.(png|jpe?g|webp|gif|hdr|ktx2|wav|mp3|ogg|m4a|flac|opus)$/i;
  const leaked = catalog.packs.flatMap(pack => pack.files
    .filter(file => binary.test(file.path))
    .map(file => `library/guides/design-assets/${pack.pack_id}/${file.path}`)
    .filter(path => tracked.has(path)));
  expect(leaked).toEqual([]);
  expect(defaultPackBaseUrl()).toBe("https://github.com/killissue/forma/releases/download/packs-v1/");
});

test("missing packed library binaries degrade to missing_pack metadata", async () => {
  const data = testDir("pack-library-missing");
  const status = await resourceSyncStatus(resolve(root, "library"), ["vcsl-wood"], { dataDir: data });
  expect(status.missing).toContain("vcsl-wood");
  expect(status.missing_packs?.["vcsl-wood"]).toMatchObject({
    pack_id: "vcsl-wood", version: "1", state: "available",
    download: { action: "ensurePack", pack_id: "vcsl-wood", version: "1" },
  });
});
