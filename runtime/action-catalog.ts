import { z, type ActionsModule } from "./actions";

export function describeActions(actions: ActionsModule, schema = false, name?: string) {
  if (name !== undefined && !Object.hasOwn(actions, name)) throw new Error(`未知动作：${name}`);
  const entries = name === undefined ? Object.entries(actions) : [[name, actions[name]!] as const];
  return entries.map(([key, action]) => {
    const entry: Record<string, unknown> = { name: key, description: action.description };
    if (schema) {
      entry["request"] = z.toJSONSchema(action.publicRequest ?? action.request, { io: "input", unrepresentable: "any" });
      entry["response"] = z.toJSONSchema(action.response, { unrepresentable: "any" });
    }
    return entry;
  });
}
