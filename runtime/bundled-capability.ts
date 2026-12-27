import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export async function installBundledCapability(slug: "forma-motion" | "forma-choreography" | "forma-svg" | "rewrite-video-draft" | "the-master-prompt" | "finn-light-rhythm" | "finn-qhd", root: string, dataDirectory: string, call: (name: string, args: unknown) => Promise<{ data: unknown }>) {
  const marker = resolve(dataDirectory, `capability-${slug}-v1.json`);
  if (existsSync(marker)) return;
  const manifest = resolve(root, `scripts/capabilities/${slug}.json`);
  const files = slug === "forma-motion" ? ["shared/motion-score.ts", "client/src/live/scenes/pulse.live.ts"]
    : slug === "forma-choreography" ? ["shared/press-play.json","shared/press-motion.ts","shared/motion-optics.ts",
      "shared/motion-camera.ts","scripts/lib/audio-spectrum.mjs","scripts/lib/motion-run.mjs","client/src/motion/render.ts",
      "client/src/motion/resonance.scene.ts","scripts/render-motion.mjs"]
    : slug === "forma-svg" ? ["client/src/SketchPicture.tsx", "client/src/SketchSurfacePicture.tsx"]
    : slug === "finn-light-rhythm" ? ["integrations/finn/finn.mjs"]
    : slug === "finn-qhd" ? ["integrations/finn/cli.mjs", "integrations/finn/render-qhd.cjs"]
    : [`.agents/skills/${slug}/SKILL.md`];
  if (!existsSync(manifest) || !files.every(file => existsSync(resolve(root,file)))) return;
  const capability = JSON.parse(readFileSync(manifest, "utf8")) as { slug: string; kind: string; status?: string; wired_evidence?: unknown };
  // wired 证据门：内置能力以清单与实现文件齐全为探针证据。
  if (capability.status === "wired" && !capability.wired_evidence) capability.wired_evidence = { kind: "probe", ref: "bundled files present: " + files.join(", ") };
  if (capability.slug !== slug || capability.kind !== (slug === "forma-motion" || slug === "forma-choreography" || slug === "forma-svg" || slug === "finn-qhd" ? "graphics-rendering" : slug === "finn-light-rhythm" ? "graphics-library" : "skill")) throw new Error("内置能力标识不一致");
  const { capabilities } = (await call("listCapabilities", { query: slug })).data as { capabilities: { slug: string }[] };
  if (!capabilities.some(item => item.slug === slug)) await call("upsertCapability", capability);
  // 保留本机已有登记；用户主动删除后，不在下次启动重新登记。
  writeFileSync(marker, JSON.stringify({ slug }) + "\n");
}
