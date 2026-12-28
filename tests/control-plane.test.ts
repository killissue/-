import { expect, test } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import {
  authorizeMutatingRequest, classifyHttpError, createConcurrencyGuard, createControlToken,
  isolatedContentHeaders, portTokenPath, sanitizeErrorMessage, tokensMatch, writeControlToken,
} from "../runtime/control-plane";
import { CanvasWriteError } from "../shared/canvas-write-error";
import { BusinessError } from "../server/src/actions/lib/audit";

const root = resolve(import.meta.dir, "..");

async function unusedPort(): Promise<number> {
  const { createServer } = await import("node:net");
  const listener = createServer();
  await new Promise<void>((done, fail) => listener.once("error", fail).listen(0, "127.0.0.1", done));
  const info = listener.address();
  await new Promise<void>((done, fail) => listener.close(error => error ? fail(error) : done()));
  if (!info || typeof info === "string") throw new Error("Missing test port");
  return info.port;
}

async function startServer(data: string, extra: Record<string, string> = {}) {
  const port = await unusedPort();
  const server = Bun.spawn([process.execPath, "runtime/server.ts"], {
    cwd: root,
    env: { ...process.env, DIRECTOR_PORT: String(port), DIRECTOR_DATA_DIR: data, ...extra },
    stdout: "ignore",
    stderr: "pipe",
  });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) break;
    const health = await fetch(base + "/api/health", { signal: AbortSignal.timeout(300) }).then(r => r.json()).catch(() => null);
    if (health?.pid === server.pid) { ready = true; break; }
    await Bun.sleep(60);
  }
  if (!ready) {
    const err = await new Response(server.stderr).text().catch(() => "");
    server.kill();
    throw new Error("control plane test server failed to start" + (err ? `: ${err}` : ""));
  }
  const token = (await readFile(resolve(data, "control-token"), "utf8")).trim();
  return { server, base, token, port };
}

test("control tokens compare in constant time and mutating requests accept bearer or cookie", () => {
  const token = createControlToken();
  expect(token.length).toBeGreaterThan(20);
  expect(tokensMatch(token, token)).toBe(true);
  expect(tokensMatch(token, "nope")).toBe(false);
  const bearer = new Request("http://127.0.0.1/api/backup", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
  const cookie = new Request("http://127.0.0.1/api/backup", { method: "POST", headers: { Cookie: `director_control=${token}` } });
  const missing = new Request("http://127.0.0.1/api/backup", { method: "POST" });
  expect(authorizeMutatingRequest(bearer, token)).toBe(true);
  expect(authorizeMutatingRequest(cookie, token)).toBe(true);
  expect(authorizeMutatingRequest(missing, token)).toBe(false);
});

test("isolated HTML uses sandbox allow-scripts without allow-same-origin", () => {
  const html = isolatedContentHeaders("/guides/design-assets/demo/skill-map.html", "text/html");
  expect(html["Content-Security-Policy"]).toContain("sandbox allow-scripts");
  expect(html["Content-Security-Policy"]).not.toContain("allow-same-origin");
  const svg = isolatedContentHeaders("/guides/design-assets/public-sign-figure/front.svg", "image/svg+xml");
  expect(svg["Content-Security-Policy"]).toContain("sandbox");
  expect(svg["Content-Security-Policy"]).not.toContain("allow-scripts");
  expect(isolatedContentHeaders("/assets/app.js", "text/javascript")).toEqual({});
  const deliverable = isolatedContentHeaders("/deliverables/preview.html", "text/html");
  expect(deliverable["Content-Security-Policy"]).toContain("sandbox allow-scripts");
  expect(deliverable["Content-Security-Policy"]).not.toContain("allow-same-origin");
});

test("error classification distinguishes 4xx from 5xx and strips filesystem paths", () => {
  expect(sanitizeErrorMessage("ENOENT: /home/ubuntu/secret/app.db")).toBe("ENOENT: [path]");
  expect(sanitizeErrorMessage("failed C:\\Users\\me\\data\\app.db")).toContain("[path]");
  expect(classifyHttpError(new BusinessError("案件已结案"))).toMatchObject({ status: 400, body: { error: "案件已结案" } });
  expect(classifyHttpError(new CanvasWriteError({
    code: "canvas_write_rejected", message_zh: "画布写入被拒绝", rejected: [], fix_hint: "刷新",
  })).status).toBe(400);
  const missing = Object.assign(new Error("ENOENT: no such file or directory, open '/tmp/forma/missing.db'"), { code: "ENOENT" });
  const classified = classifyHttpError(missing);
  expect(classified.status).toBe(500);
  expect(classified.body.error).toBe("内部错误");
  expect(JSON.stringify(classified.body)).not.toContain("/tmp/forma");
});

test("review edit concurrency guard rejects overlap", () => {
  const guard = createConcurrencyGuard(1);
  expect(guard.tryAcquire()).toBe(true);
  expect(guard.tryAcquire()).toBe(false);
  guard.release();
  expect(guard.tryAcquire()).toBe(true);
  guard.release();
});

test("token file is written with owner-only permissions where supported", async () => {
  const dir = testDir("control-token-mode");
  const token = createControlToken();
  const path = writeControlToken(dir, token, 18735);
  expect((await readFile(path, "utf8")).trim()).toBe(token);
  expect(portTokenPath(18735, dir).startsWith(dir)).toBe(true);
  expect(portTokenPath(18735, dir)).not.toContain("/tmp/");
  expect((await readFile(portTokenPath(18735, dir), "utf8")).trim()).toBe(token);
  if (process.platform !== "win32") {
    const { statSync } = await import("node:fs");
    expect(statSync(path).mode & 0o777).toBe(0o600);
  }
});

test("mutating endpoints require the startup token and isolated content sends CSP", async () => {
  const fixture = testDir("control-plane-http");
  const library = resolve(fixture, "library");
  await mkdir(resolve(library, "guides", "demo"), { recursive: true });
  await mkdir(resolve(library, "design-systems"), { recursive: true });
  await writeFile(resolve(library, "guides", "demo", "preview.html"), "<!doctype html><title>preview</title><script>window.preview=1</script>");
  await writeFile(resolve(library, "guides", "demo", "mark.svg"), "<svg xmlns='http://www.w3.org/2000/svg'></svg>");
  const data = resolve(fixture, "data");
  const deliverables = resolve(fixture, "deliverables");
  await mkdir(deliverables, { recursive: true });
  await writeFile(resolve(deliverables, "preview.html"), "<!doctype html><title>delivery</title>");
  const { server, base, token } = await startServer(data, { DIRECTOR_LIBRARY_DIR: library, DIRECTOR_DELIVERABLES_DIR: deliverables });
  try {
    const denied = await fetch(base + "/api/backup", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    expect(denied.status).toBe(401);
    expect(await denied.json()).toMatchObject({ ok: false });

    const allowed = await fetch(base + "/api/backup", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: "{}",
    });
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toMatchObject({ ok: true });

    const html = await fetch(base + "/guides/demo/preview.html");
    expect(html.status).toBe(200);
    expect(html.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
    expect(html.headers.get("content-security-policy")).not.toContain("allow-same-origin");
    expect(html.headers.get("access-control-allow-origin")).toBe("null");

    const svg = await fetch(base + "/guides/demo/mark.svg");
    expect(svg.headers.get("content-security-policy")).toContain("sandbox");
    expect(svg.headers.get("content-security-policy")).not.toContain("allow-same-origin");

    const delivered = await fetch(base + "/deliverables/preview.html");
    expect(delivered.status).toBe(200);
    expect(delivered.headers.get("content-security-policy")).toContain("sandbox allow-scripts");

    const deniedPack = await fetch(base + "/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ensurePack", args: { pack_id: "tiny-sound" } }),
    });
    expect(deniedPack.status).toBe(401);

    const deniedImport = await fetch(base + "/api/pack-import", { method: "POST", body: new FormData() });
    expect(deniedImport.status).toBe(401);

    const deniedImportAction = await fetch(base + "/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "importPack", args: { pack_id: "tiny-sound", archive_base64: "YQ==" } }),
    });
    expect(deniedImportAction.status).toBe(401);

    const badHost = await fetch(base + "/api/health");
    expect(badHost.status).toBe(200);

    const invalid = await fetch(base + "/api/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: "{",
    });
    expect(invalid.status).toBe(400);
    const payload = await invalid.json() as { error: string };
    expect(payload.error).not.toMatch(/\/(?:home|tmp|workspace)\//);
    expect(payload.error).not.toContain(data);
  } finally {
    server.kill();
    await server.exited;
    await rm(fixture, { recursive: true, force: true, maxRetries: 3 });
  }
}, 20_000);
