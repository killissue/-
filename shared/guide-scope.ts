export function guideScope(id: string): "project" | "web" {
  return id.startsWith("scene/") || id.startsWith("characters/") ? "project" : "web";
}
