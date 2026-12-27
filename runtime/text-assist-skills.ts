import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { builtInSkillKind, builtInUnitRef, registeredSkillKind, preprocessStageOf } from "../shared/skill-kind";
import { getDesignRegistry } from "../server/src/design-registry";
import { readBuiltInSkillGuidance } from "../server/src/actions/reusable-units";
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
    const source=Bun.file(file);
    const head=(await source.slice(0, 16_800).text()).trim();
    if (source.size<=16_800 && head.length<=4200) return head;
    const tail=(await source.slice(Math.max(0,source.size-4800)).text()).trimEnd();
    return head.slice(0,3150)+"\n[…篇幅受限，已省略中段…]\n"+tail.slice(-1000);
  } catch {
    return "";
  }
}

export async function resolveTextAssistSkills(slugs: string[], catalog: TextAssistCatalogEntry[], skillRoot: string, projectRoot?: string, purpose:"text"|"preprocess"="text") {
  const registered = new Map(catalog.filter(item => registeredSkillKind(item.kind) && (purpose==="preprocess"?!!preprocessStageOf(item.slug):!preprocessStageOf(item.slug))).map(item => [item.slug, item]));
  const entries = slugs.map(slug => registered.get(slug));
  if (entries.some(item => !item)) return null;
  const systemsDir = projectRoot && entries.some(item => item?.kind === builtInSkillKind) ? resolve(projectRoot, "library/design-systems") : null;
  const builtIns = systemsDir ? getDesignRegistry(true, systemsDir).units : [];
  const resolved = await Promise.all(entries.map(async (item): Promise<TextAssistSkill | null> => {
    const entry = item!;
    const shared = { slug: entry.slug, name: entry.name.slice(0, 160), description: entry.description.slice(0, 600),
      checks: entry.checks.slice(0, 5).map(check => check.slice(0, 200)) };
    if (entry.kind === builtInSkillKind) {
      const ref = builtInUnitRef(entry);
      const unit = ref && builtIns.find(unit => unit.origin === "manifest" && unit.manifest.kind === "skill" &&
        unit.manifest.status === "verified" && unit.manifest.production_ready && unit.ref === ref.path && unit.content_hash === ref.content_hash);
      const guidance = unit && systemsDir ? await readBuiltInSkillGuidance(systemsDir, unit) : "";
      return guidance ? { ...shared, source: "builtin", guidance } : null;
    }
    const bundled = projectRoot && (entry.slug === "rewrite-video-draft" || entry.slug === "rule-adventure-draft" || !!preprocessStageOf(entry.slug))
      ? await installedGuidance(resolve(projectRoot, ".agents", "skills"), entry.slug) : "";
    const installed = bundled || await installedGuidance(skillRoot, entry.slug);
    return {
      ...shared, source: installed ? "installed" : "registry",
      guidance: installed || (entry.interfaces.find(face => face.face === "skill")?.note ?? "").slice(0, 350),
    };
  }));
  return resolved.some(item => item === null) ? null : resolved.filter((item): item is TextAssistSkill => item !== null);
}
