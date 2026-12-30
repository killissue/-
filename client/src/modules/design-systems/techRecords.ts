export const labels = { main: "主技术栈", branch: "分支技术栈", route: "技术路线" };
export type Role = keyof typeof labels;
export const marker = "forma-tech-v1";

type Entry = { id: string; tags: string[]; status: string; name: string };
export function roleOf(row: Entry): Role | undefined {
  if (!row.tags.includes(marker)) return;
  const roles = (Object.keys(labels) as Role[]).filter(k => row.tags.includes(labels[k]));
  return roles.length === 1 ? roles[0] : undefined;
}

export function routeIssues(ids: string[], rows: Entry[]) {
  const issues: string[] = [];
  if (!ids.length) issues.push("请选择一套主技术栈");
  if (ids.length > 40) issues.push("一条路线最多关联 40 套技术栈");
  if (new Set(ids).size !== ids.length) issues.push("技术栈不可重复");
  ids.forEach((id, index) => {
    const row = rows.find(item => item.id === id);
    if (!row) issues.push("找不到技术栈 " + id);
    else if (row.status === "deprecated") issues.push(row.name + " 已停用");
    else if (roleOf(row) !== (index ? "branch" : "main"))
      issues.push(row.name + " 应为" + (index ? labels.branch : labels.main));
  });
  return issues;
}

export function moduleLines(value: string) {
  return [...new Set(value.split(/\r?\n/).map(s => s.trim()).filter(Boolean))];
}

export function reorder(ids: string[], index: number, delta: -1 | 1) {
  const other = index + delta;
  if (index < 1 || other < 1 || index >= ids.length || other >= ids.length) return ids;
  const next = ids.slice();
  next[index] = ids[other]!;
  next[other] = ids[index]!;
  return next;
}
