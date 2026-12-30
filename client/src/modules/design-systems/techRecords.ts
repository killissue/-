export const labels = { main: "主技术栈", branch: "分支技术栈", route: "技术路线" };
export type Role = keyof typeof labels;
export const marker = "forma-tech-v1";

type Entry = { id: string; tags: string[]; status: string; name: string; parents?: string[] };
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
  let main = "";
  ids.forEach((id, index) => {
    const row = rows.find(item => item.id === id);
    if (!row) issues.push("找不到技术栈 " + id);
    else if (row.status === "deprecated") issues.push(row.name + " 已停用");
    else if (roleOf(row) === "main") main = row.id;
    else if (roleOf(row) !== "branch" || index === 0 || !main)
      issues.push("每个阶段须从主技术栈开始");
    else if (row.parents && !row.parents.includes(main))
      issues.push(row.name + " 未挂在当前阶段的主栈下");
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

export function stages(ids: string[], rows: Entry[]) {
  const groups: string[][] = [];
  for (const id of ids) {
    const row = rows.find(item => item.id === id);
    if (!groups.length || (row && roleOf(row) === "main")) groups.push([]);
    groups[groups.length - 1]!.push(id);
  }
  return groups;
}

export function moveStage(groups: string[][], i: number, offset: -1 | 1) {
  const result = groups.slice();
  const other = i + offset;
  if (result[i] && result[other]) {
    const group = result[i]!;
    result[i] = result[other]!;
    result[other] = group;
  }
  return result.flat();
}
