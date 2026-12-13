import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export const bundledSkillSlugs = ["rewrite-video-draft", "the-master-prompt", "write-science-narration"] as const;

export async function installBundledSkill(slug: (typeof bundledSkillSlugs)[number], root: string, dataDirectory: string, call: (name: string, args: unknown) => Promise<{ data: unknown }>) {
  const marker = resolve(dataDirectory, `capability-${slug}-v1.json`);
  if (existsSync(marker)) return;
  const manifest = resolve(root, `scripts/capabilities/${slug}.json`);
  const skill = resolve(root, `.agents/skills/${slug}/SKILL.md`);
  if (!existsSync(manifest) || !existsSync(skill)) return;
  const capability = JSON.parse(readFileSync(manifest, "utf8")) as { slug: string; kind: string };
  if (capability.slug !== slug || capability.kind !== "skill") throw new Error("内置 Skill 标识不一致");
  const { capabilities } = (await call("listCapabilities", { query: slug })).data as { capabilities: { slug: string }[] };
  if (!capabilities.some(item => item.slug === slug)) await call("upsertCapability", capability);
  // 保留本机已有登记；用户主动删除后，不在下次启动重新登记。
  writeFileSync(marker, JSON.stringify({ slug }) + "\n");
}
