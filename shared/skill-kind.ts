export function registeredSkillKind(kind: string) {
  const value = kind.trim().toLowerCase();
  return value === "skill" || value === "skill-pack" ? value : undefined;
}
