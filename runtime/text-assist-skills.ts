import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { registeredSkillKind } from "../shared/skill-kind";
import type { TextAssistSkillReference } from "../shared/text-assist";

export type TextAssistCatalogEntry = {
  slug: string; name: string; kind: string; description: string; checks: string[]; interfaces: { face: string; note: string }[];
};
export type TextAssistSkill = TextAssistSkillReference & { guidance: string; description: string; checks: string[] };

async function installedGuidance(skillRoot: string, slug: string) {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(slug)) return "";
  try {
    const root = await realpath(skillRoot);
    const file = await realpath(resolve(root, slug, "SKILL.md"));
    const path = relative(root, file);
    if (!path || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path) || !(await stat(file)).isFile()) return "";
    return (await Bun.file(file).slice(0, 9600).text()).trim().slice(0, 4200);
  } catch {
    return "";
  }
}

export async function resolveTextAssistSkills(slugs: string[], catalog: TextAssistCatalogEntry[], skillRoot: string, projectRoot?: string) {
  const registered = new Map(catalog.filter(item => registeredSkillKind(item.kind)).map(item => [item.slug, item]));
  const entries = slugs.map(slug => registered.get(slug));
  if (entries.some(item => !item)) return null;
  return Promise.all(entries.map(async item => {
    const entry = item!;
    const bundled = projectRoot && entry.slug === "rewrite-video-draft"
      ? await installedGuidance(resolve(projectRoot, ".agents", "skills"), entry.slug) : "";
    const installed = bundled || await installedGuidance(skillRoot, entry.slug);
    return {
      slug: entry.slug, name: entry.name.slice(0, 160), source: installed ? "installed" : "registry",
      guidance: installed || (entry.interfaces.find(face => face.face === "skill")?.note ?? "").slice(0, 350),
      description: entry.description.slice(0, 600), checks: entry.checks.slice(0, 5).map(check => check.slice(0, 200)),
    } satisfies TextAssistSkill;
  }));
}
