export const builtInSkillKind = "builtin-skill";
export const builtInResourceKind = "builtin-resource";

export function isBuiltInUnitKind(kind: string) {
  return kind === builtInSkillKind || kind === builtInResourceKind;
}

export function builtInUnitRef(item: { kind: string; interfaces: { face: string; note: string }[] }) {
  if (!isBuiltInUnitKind(item.kind)) return undefined;
  const note = item.interfaces.find(entry => entry.face === (item.kind === builtInSkillKind ? "skill" : "file"))?.note;
  const match = /^(library\/design-systems\/.+\/unit\.json)#([a-f0-9]{64})$/u.exec(note ?? "");
  return match?.[1] && match[2] ? { path: match[1], content_hash: match[2] } : undefined;
}

export const reuseBenefits = {
  "new-capability": "新增能力",
  efficiency: "效率提升",
  quality: "质量提升",
  interaction: "交互体验提升",
} as const;

export function registeredSkillKind(kind: string) {
  const value = kind.trim().toLowerCase();
  if (value === builtInSkillKind) return "skill";
  return value === "skill" || value === "skill-pack" ? value : undefined;
}

// Technical routes are compositional capabilities, not skills or separate
// tool implementations. Existing arbitrary capability kinds remain functions.
export const technicalRouteKind = "technical-route";
export type CapabilityCategory = "all" | "skill" | "route" | "other";
export function capabilityCategoryOf(kind: string): Exclude<CapabilityCategory,"all"> {
  if (kind.trim().toLowerCase() === technicalRouteKind) return "route";
  return registeredSkillKind(kind) ? "skill" : "other";
}

// Dedicated stage skills remain in the existing Skill category, but must not
// be accidentally used as rewrite/default or generic drawing guidance.
export const preprocessSkills = { graph: "preprocess-relation-graph", progression: "preprocess-story-progression" } as const;
export type PreprocessStage = keyof typeof preprocessSkills;
export function preprocessStageOf(slug:string):PreprocessStage|undefined {
  return slug===preprocessSkills.graph?"graph":slug===preprocessSkills.progression?"progression":undefined;
}
export function manuscriptSkill(item:{kind:string;slug:string}) {return registeredSkillKind(item.kind)&&!preprocessStageOf(item.slug);}
