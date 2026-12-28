import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export async function installBundledHardlight(root: string, dataDirectory: string, call: (name: string, args: unknown) => Promise<{ data: unknown }>) {
  const marker = resolve(dataDirectory, "capability-hardlight-news-v1.json");
  if (existsSync(marker)) return;
  const asset = resolve(root, "library/guides/design-assets/hardlight-news");
  const sharedManifest = resolve(root, "shared/capabilities/hardlight-news.json");
  const manifest = existsSync(sharedManifest) ? sharedManifest : resolve(root, "scripts/capabilities/hardlight-news.json");
  if (![manifest, ...["index.html", "src/engine.js", "src/scene.js", "src/app.js", "src/dialogue-cues.js", "src/performance.js", "src/photo-board.js", "render.mjs"].map(file => resolve(asset, file))].every(existsSync)) return;
  const capability: { slug: string; status?: string; wired_evidence?: unknown } = JSON.parse(readFileSync(manifest, "utf8"));
  if (capability.status === "wired" && !capability.wired_evidence) capability.wired_evidence = { kind: "probe", ref: "bundled files present: library/guides/design-assets/hardlight-news" };
  if (capability.slug !== "hardlight-news") throw new Error("内置硬边投光的能力标识不一致");
  const { capabilities } = (await call("listCapabilities", { query: capability.slug })).data as { capabilities: { slug: string }[] };
  if (!capabilities.some(item => item.slug === capability.slug)) await call("upsertCapability", capability);
  // Keep manually edited entries intact, and do not resurrect a deliberately deleted one.
  writeFileSync(marker, JSON.stringify({ slug: capability.slug }) + "\n");
}
