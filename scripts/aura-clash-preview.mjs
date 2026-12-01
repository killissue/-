// Standalone, loopback-only preview: never load third-party code into the director's origin.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../integrations/aura-clash-ui/", import.meta.url);
const require = createRequire(import.meta.url);
// Vite already installs a compatible esbuild; resolve it using Vite's dependency location.
const { build } = createRequire(require.resolve("vite/package.json"))("esbuild");
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("upstream/src/all.js", root))],
  outfile: "aura-clash.js", bundle: true, write: false, format: "esm", minify: true, target: "es2022",
  loader: { ".css": "text" }, define: { __SOUNDS__: JSON.stringify("/unused-samples/") },
  banner: { js: "/* Aura Clash UI, Copyright (c) 2026 Justin Finkelman, MIT. License: /LICENSE */" },
});
const map = new Map([
  ["/", ["text/html; charset=utf-8", await readFile(new URL("preview.html", root))]],
  ["/preview.js", ["text/javascript; charset=utf-8", await readFile(new URL("preview.js", root))]],
  ["/aura-clash.js", ["text/javascript; charset=utf-8", outputFiles[0].contents]],
  ["/LICENSE", ["text/plain; charset=utf-8", await readFile(new URL("upstream/LICENSE", root))]],
]);
const port = Number(process.env.AURA_PREVIEW_PORT ?? 18749);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("无效的 AURA_PREVIEW_PORT");
const server = createServer((req, res) => {
  const address = server.address();
  if (typeof address !== "object" || !address || req.headers.host !== `127.0.0.1:${address.port}`) { res.writeHead(403).end(); return; }
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, { Allow: "GET, HEAD" }).end(); return; }
  const entry = map.get(req.url);
  if (!entry) { res.writeHead(404).end(); return; }
  res.writeHead(200, {
    "Content-Type": entry[0], "Content-Length": entry[1].byteLength,
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
  });
  res.end(req.method === "HEAD" ? undefined : entry[1]);
});
server.listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${server.address().port}/`));
