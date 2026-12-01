import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export async function installBundledDraftSkill(root: string, dataDirectory: string, call: (name: string, args: unknown) => Promise<{ data: unknown }>) {
  const slug = "rewrite-video-draft";
  const marker = resolve(dataDirectory, "capability-rewrite-video-draft-v1.json");
  if (existsSync(marker)) return;
  const manifest = resolve(root, "scripts/capabilities/rewrite-video-draft.json");
  const skill = resolve(root, ".agents/skills/rewrite-video-draft/SKILL.md");
  if (!existsSync(manifest) || !existsSync(skill)) return;
  const capability = JSON.parse(readFileSync(manifest, "utf8")) as { slug: string; kind: string };
  if (capability.slug !== slug || capability.kind !== "skill") throw new Error("内置文案 Skill 标识不一致");
  const { capabilities } = (await call("listCapabilities", { query: slug })).data as { capabilities: { slug: string }[] };
  if (!capabilities.some(item => item.slug === slug)) await call("upsertCapability", capability);
  // 保留本机已有登记；用户主动删除后，不在下次启动重新登记。
  writeFileSync(marker, JSON.stringify({ slug }) + "\n");
}
