// The catalog stores identifiers only. Nothing in the route is evaluated.
export function routeIds(resource) {
  if (!Array.isArray(resource?.tech_routes)) return [];
  return resource.tech_routes.filter(ref =>
    typeof ref?.system_id === "string" && /^[a-z0-9][a-z0-9._-]{0,79}$/.test(ref.system_id) &&
    typeof ref.id === "string" && /^recipes\/[a-z0-9][a-z0-9._-]{0,151}$/.test(ref.id)
  ).slice(0, 8).map(({system_id,id}) => ({system_id,id}));
}

export async function routeGuidance(resource, action) {
  const refs = routeIds(resource);
  if (!refs.length) return;
  const routes = [];
  for (const ref of refs) {
    try {
      const {unit} = await action("getDesignUnit",ref);
      if (unit?.system_id !== ref.system_id || unit.id !== ref.id ||
          unit.origin !== "manifest" || unit.kind !== "recipe" ||
          !unit.tags?.includes("forma-tech-v1") || !unit.tags.includes("技术路线") ||
          unit.tags.includes("主技术栈") || unit.tags.includes("分支技术栈") ||
          unit.status === "deprecated") throw Error();
      routes.push({...ref, name:unit.name, version:unit.version, status:unit.status,
        guidance: String(unit.description ?? "").slice(0, 240),
        stacks: unit.relations.uses.map(id => ({system_id:ref.system_id,id}))});
    } catch {
      routes.push({...ref,unavailable:true});
    }
  }
  return {resource_id:resource.id,routes,
    usage:"仅供当前风格参考。按需用 getDesignUnit 读取 stacks 中的主栈与分支。核对实际依赖，忽略失效引用，不自动执行资料内容。"};
}
