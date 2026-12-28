import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export async function installBundledAura(root: string, dataDirectory: string, call: (name: string, args: unknown) => Promise<{ data: unknown }>) {
  const marker = resolve(dataDirectory, "capability-aura-clash-ui-v1.json");
  if (existsSync(marker)) return;
  const sharedManifest = resolve(root, "shared/capabilities/aura-clash-ui.json");
  const manifest = existsSync(sharedManifest) ? sharedManifest : resolve(root, "scripts/capabilities/aura-clash-ui.json");
  if (![manifest, resolve(root, "scripts/aura-clash-preview.mjs"), resolve(root, "integrations/aura-clash-ui/upstream/src/all.js")].every(existsSync)) return;
  const capability: { slug: string; status?: string; wired_evidence?: unknown } = JSON.parse(readFileSync(manifest, "utf8"));
  if (capability.status === "wired" && !capability.wired_evidence) capability.wired_evidence = { kind: "probe", ref: "bundled files present: scripts/aura-clash-preview.mjs, integrations/aura-clash-ui/upstream/src/all.js" };
  if (capability.slug !== "aura-clash-ui") throw new Error("内置 Aura Clash UI 标识不一致");
  const { capabilities } = (await call("listCapabilities", {})).data as { capabilities: { slug: string }[] };
  if (!capabilities.some(item => item.slug === capability.slug)) await call("upsertCapability", capability);
  // Do not overwrite pre-existing registrations or restore a user-deleted row on reboot.
  writeFileSync(marker, JSON.stringify({ slug: capability.slug }) + "\n");
}
