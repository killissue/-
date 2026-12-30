import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export async function installBundledCapability(slug: "forma-motion" | "forma-choreography" | "forma-svg" | "rewrite-video-draft" | "rule-adventure-draft" | "preprocess-relation-graph" | "preprocess-story-progression" | "finn-light-rhythm" | "finn-qhd" | "forma-route-storybook-3d" | "forma-route-paper-bake-2d" | "forma-vfx-rain" | "forma-spatial-stage" | "forma-render-direction" | "forma-graphic-composition", root: string, dataDirectory: string, call: (name: string, args: unknown) => Promise<{ data: unknown }>) {
  const marker = resolve(dataDirectory, `capability-${slug}-v1.json`);
  if (existsSync(marker)) return;
  const sharedManifest = resolve(root, `shared/capabilities/${slug}.json`);
  const manifest = existsSync(sharedManifest) ? sharedManifest : resolve(root, `scripts/capabilities/${slug}.json`);
  const isRoute = slug === "forma-route-storybook-3d" || slug === "forma-route-paper-bake-2d";
  const files = slug === "forma-route-storybook-3d"
    ? ["shared/story-stage.ts","shared/story-stage-art.ts","client/src/story-stage/story-viewport-engine.ts","examples/storybook-persona-baseline/render.mjs","examples/storybook-persona-baseline/reference-evidence.json"]
    : slug === "forma-route-paper-bake-2d"
    ? ["integrations/paper-bake/bake.mjs","integrations/paper-bake/legacy/print-fx.js","integrations/paper-bake/render.py","integrations/paper-bake/reference-evidence.json"]
    : slug === "forma-vfx-rain" ? ["shared/vfx/rain.ts","client/src/story-stage/vfx-rain-adapter.ts","examples/vfx-rain-baseline/sample.mjs","examples/vfx-rain-baseline/rain.json"]
    : slug === "forma-spatial-stage" ? ["shared/spatial-field.ts","shared/story-stage.ts","client/src/story-stage/spring.ts","client/src/story-stage/transfer-layer.ts","client/src/story-stage/graphic.ts"]
    : slug === "forma-render-direction" ? ["shared/render-direction.ts","shared/render-direction-schema.ts","client/src/story-stage/render-look.ts","client/src/story-stage/native-surface-effects.ts","client/src/story-stage/environment-sound-player.ts","server/src/story-environment-audio.ts"]
    : slug === "forma-graphic-composition" ? ["shared/vector-design-unit/composition.ts","shared/vector-design-unit/index.ts","shared/vector-design-unit/sanitize.ts","library/guides/scene/graphic-composition.md"]
    : slug === "forma-motion" ? ["shared/motion-score.ts", "client/src/live/scenes/pulse.live.ts"]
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
  if (isRoute && capability.status !== "registered-manual") throw new Error("组合技术路线必须如实登记为需手动执行与环境核验");
  if (capability.slug !== slug || capability.kind !== (isRoute ? "technical-route" : slug === "forma-motion" || slug === "forma-choreography" || slug === "forma-svg" || slug === "finn-qhd" || slug === "forma-spatial-stage" || slug === "forma-render-direction" || slug === "forma-graphic-composition" ? "graphics-rendering" : slug === "finn-light-rhythm" || slug === "forma-vfx-rain" ? "graphics-library" : "skill")) throw new Error("内置能力标识不一致");
  const { capabilities } = (await call("listCapabilities", { query: slug })).data as { capabilities: { slug: string }[] };
  if (!capabilities.some(item => item.slug === slug)) await call("upsertCapability", capability);
  // 保留本机已有登记；用户主动删除后，不在下次启动重新登记。
  writeFileSync(marker, JSON.stringify({ slug }) + "\n");
}
