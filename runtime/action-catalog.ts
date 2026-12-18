import { z, type ActionsModule } from "./actions";

export function describeActions(actions: ActionsModule, schema = false, name?: string) {
  if (name !== undefined && !Object.hasOwn(actions, name)) throw new Error(`未知动作：${name}`);
  return describeSelection(actions, name === undefined ? Object.keys(actions) : [name], schema);
}

function describeSelection(actions: ActionsModule, names: string[], schema: boolean) {
  return names.map(key => {
    const action = actions[key]!;
    const entry: Record<string, unknown> = { name: key, description: action.description };
    if (schema) {
      entry["request"] = z.toJSONSchema(action.publicRequest ?? action.request, { io: "input", unrepresentable: "any" });
      entry["response"] = z.toJSONSchema(action.response, { unrepresentable: "any" });
    }
    return entry;
  });
}

function pageNumber(params: URLSearchParams, key: "limit" | "offset") {
  const value = params.get(key);
  if (value === null) return undefined;
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || (key === "limit" && (n < 1 || n > 100)))
    throw new Error(key === "limit" ? "limit 需要 1..100 的整数" : "offset 需要非负安全整数");
  return n;
}

export function readActionCatalog(actions: ActionsModule, groups: Record<string, ActionsModule>, params: URLSearchParams) {
  const schema = params.has("schema");
  const name = params.get("name") ?? undefined;
  const group = params.get("group");
  const paged = params.has("offset") || params.has("limit");
  for (const key of ["group", "groups", "offset", "limit"]) {
    if (params.getAll(key).length > 1) throw new Error(`重复的动作目录参数：${key}`);
  }
  if (params.has("groups")) {
    if (schema || name !== undefined || group !== null || paged) throw new Error("groups 仅用于列出动作组");
    return { groups: Object.entries(groups).map(([name, mod]) => ({ name, count: Object.keys(mod).length })) };
  }
  if (group === null && !paged) return { actions: describeActions(actions, schema, name) };
  if (name !== undefined) throw new Error("name 不能与分组或分页混用");
  if (group !== null && !Object.hasOwn(groups, group)) throw new Error(`未知动作组：${group}，请用 actions --groups 查看`);
  const offset = pageNumber(params, "offset") ?? 0;
  const limit = pageNumber(params, "limit");
  // 分组仅用于筛选。保持公开动作表的顺序和包装，在切页后才生成 schema。
  const names = Object.keys(actions).filter(key => group === null || Object.hasOwn(groups[group]!, key));
  const page = names.slice(offset, limit === undefined ? undefined : offset + limit);
  const end = offset + page.length;
  return {
    ...(group === null ? {} : { group }),
    total: names.length, offset, nextOffset: end < names.length ? end : null,
    actions: describeSelection(actions, page, schema),
  };
}
