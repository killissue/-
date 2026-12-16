const requiredTables = ["projects", "versions", "scenes", "capabilities", "reviews", "lessons"];
const optionalTables = ["runs", "annotations", "annotationComments", "receipts", "recipes3d", "colorSchemes", "comparisons", "logs", "lciEvents", "designRevisions", "textNotes"];
// 以记录 JSON 存放的表（collections、reviewCases 等）由 server/src/actions/lib/backup-tables.ts 登记，导入时作为 extraTables 传入

export function parseBackup(json: string, extraTables: readonly string[] = []): Record<string, unknown> {
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { throw new Error("导入失败：不是合法的 JSON"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("导入失败：需要 Forma 全量备份对象");
  const data = parsed as Record<string, unknown>;
  if (data["format"] !== "creative-harness/export@1") throw new Error("导入失败：无法识别的备份格式，请选择 Forma 导出的全量 JSON 备份");
  for (const key of [...requiredTables, ...optionalTables, ...extraTables]) {
    if (!requiredTables.includes(key) && !Object.hasOwn(data, key)) continue;
    const rows = data[key];
    if (!Array.isArray(rows)) throw new Error(`导入失败：备份 ${key} 必须是数组，缺失或错误字段不能作为空表恢复`);
    if (rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) throw new Error(`导入失败：备份 ${key} 含无效记录，未写入任何业务数据`);
  }
  return data;
}
