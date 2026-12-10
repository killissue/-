import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { clientReadiness } from "../runtime/client-readiness";

const root = resolve(import.meta.dir, "..");
const index = '<!doctype html><title>构建夹具</title><script type="module" src="/assets/app.js"></script><link rel="stylesheet" href="/assets/style.css">';

test("startup probes the built index and its script, stylesheet and preload files", async () => {
  const fixture = await mkdtemp(resolve(root, "work/client-readiness-"));
  try {
    expect((await clientReadiness(fixture)).status).toBe("not_built");
    await mkdir(resolve(fixture, "assets"));
    await writeFile(resolve(fixture, "index.html"), index + '<link rel="modulepreload" href="./assets/shared.js">');
    expect((await clientReadiness(fixture)).status).toBe("incomplete");
    await writeFile(resolve(fixture, "assets/app.js"), "export {};");
    await writeFile(resolve(fixture, "assets/style.css"), "body {}");
    expect((await clientReadiness(fixture)).status).toBe("incomplete");
    await writeFile(resolve(fixture, "assets/shared.js"), "export {};");
    expect((await clientReadiness(fixture)).status).toBe("ready");
    await writeFile(resolve(fixture, "assets/app.js"), "");
    expect((await clientReadiness(fixture)).status).toBe("incomplete");
    await writeFile(resolve(fixture, "index.html"), "<!doctype html><title>No local entry</title>");
    expect((await clientReadiness(fixture)).status).toBe("incomplete");
  } finally {
    await rm(fixture, { recursive: true, force: true, maxRetries: 3 });
  }
});

test("server keeps API ready but serves a recoverable 503 until the UI is built", async () => {
  const fixture = await mkdtemp(resolve(root, "work/client-health-http-"));
  const build = resolve(fixture, "client");
  const allocator = Bun.serve({ hostname:"127.0.0.1", port:0, fetch:() => new Response("") });
  const port = allocator.port;
  allocator.stop(true);
  const base = `http://127.0.0.1:${port}`;
  const data = resolve(fixture, "data");
  const server = Bun.spawn([process.execPath, "runtime/server.ts"], {
    cwd: root,
    env: { ...process.env, DIRECTOR_PORT: String(port), DIRECTOR_CLIENT_DIST_DIR: build, DIRECTOR_DATA_DIR: data },
    stdout: "ignore", stderr: "ignore", stdin: "ignore",
  });
  const request = (path: string, init?: RequestInit) => fetch(base + path, { ...init, signal: AbortSignal.timeout(2_000) });
  type Health = { status: string; database: string; api: {status:string}; ui: {status:string} };
  const health = async () => await (await request("/api/health")).json() as Health;
  const asBrowser = { headers: { accept: "text/html,application/xhtml+xml,*/*;q=0.8" } };
  try {
    const expectedDb = resolve(data, "app.db");
    let status: Health | null = null;
    for (let i = 0; i < 100; i++) {
      const probe = await health().catch(() => null);
      if (probe?.database === expectedDb) { status = probe; break; }
      if (server.exitCode !== null) break;
      await Bun.sleep(75);
    }
    expect(status?.database).toBe(expectedDb);
    expect(status?.status).toBe("ready");
    expect(status?.api.status).toBe("ready");
    expect(status?.ui.status).toBe("not_built");

    const page = await request("/", asBrowser);
    expect(page.status).toBe(503);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(page.headers.get("cache-control")).toBe("no-store");
    expect(await page.text()).toContain("npm run build");
    const head = await request("/index.html", { ...asBrowser, method: "HEAD" });
    expect(head.status).toBe(503);
    expect(await head.text()).toBe("");
    const machine = await request("/", { headers: { accept: "application/json" } });
    expect(machine.status).toBe(503);
    expect((await machine.json() as { ui: {status:string} }).ui.status).toBe("not_built");
    expect((await request("/api/actions")).status).toBe(200);
    expect((await request("/assets/not-there.js")).status).toBe(404);

    await mkdir(resolve(build, "assets"), { recursive: true });
    await writeFile(resolve(build, "index.html"), index);
    expect((await health()).ui.status).toBe("incomplete");
    expect((await request("/", asBrowser)).status).toBe(503);
    await writeFile(resolve(build, "assets/app.js"), "export {};");
    await writeFile(resolve(build, "assets/style.css"), "body {}");
    expect((await health()).ui.status).toBe("ready");
    const built = await request("/index.html", asBrowser);
    expect(built.status).toBe(200);
    expect(built.headers.get("content-type")).toContain("text/html");
    expect(await built.text()).toBe(index);
  } finally {
    if (server.exitCode === null) server.kill();
    await server.exited;
    await rm(fixture, { recursive: true, force: true, maxRetries: 3 });
  }
}, 20_000);
