// 指南与项目色板共用轻量统计，不改设计资源、技能的已有计数口径。
import { inArray, sql } from "drizzle-orm";
import { type LocalDatabase, z } from "../../../../runtime/actions";
import { favoriteFirst } from "../../../../shared/library-ranking.mjs";
import * as schema from "../../schema";

const settings = schema.settings;
const prefix = "picker_stats:";
type DB = Pick<LocalDatabase<typeof schema>, "select" | "insert" | "delete">;
export type PickerKind = "guide" | "palette";
export const pickerStatSchema = z.object({ favorite: z.boolean(), uses: z.number().int().nonnegative() });
export const pickerStatsSchema = z.object({
  guide: z.record(z.string(), pickerStatSchema),
  palette: z.record(z.string().regex(/^[1-9]\d*$/), pickerStatSchema),
});
export type PickerStats = z.infer<typeof pickerStatsSchema>;
const keyFor = (kind: PickerKind, id: string | number) => `${prefix}${kind}:${id}`;

export function readPickerStats(db: DB): PickerStats {
  const result: PickerStats = { guide: Object.create(null), palette: Object.create(null) };
  for (const row of db.select().from(settings).where(sql`${settings.key} GLOB ${prefix + "*"}`).all()) {
    const match = /^picker_stats:(guide|palette):(.+)$/.exec(row.key);
    if (!match) continue;
    try {
      const item = pickerStatSchema.parse(JSON.parse(row.value));
      result[match[1] as PickerKind][match[2]!] = item;
    } catch { /* 忽略无效历史设置。 */ }
  }
  return result;
}

export function rankPickerItems<T extends { id: string | number }>(items: readonly T[], stats: PickerStats[PickerKind]) {
  return favoriteFirst(items, item => stats[item.id]?.favorite === true,
    (a, b) => (stats[b.id]?.uses ?? 0) - (stats[a.id]?.uses ?? 0));
}

export function setPickerFavorite(db: DB, kind: PickerKind, id: string | number, favorite: boolean) {
  db.insert(settings).values({ key: keyFor(kind, id), value: JSON.stringify({ favorite, uses: 0 }) })
    .onConflictDoUpdate({ target: settings.key, set: { value: sql`json_set(${settings.value}, '$.favorite', json(${String(favorite)}))` } }).run();
}

export function recordPickerUse(db: Pick<DB, "insert">, kind: PickerKind, ids: readonly (string | number)[]) {
  for (const id of new Set(ids)) db.insert(settings).values({ key: keyFor(kind, id), value: '{"favorite":false,"uses":1}' })
    .onConflictDoUpdate({ target: settings.key, set: {
      value: sql`json_set(${settings.value}, '$.uses', coalesce(json_extract(${settings.value}, '$.uses'), 0) + 1)`,
    } }).run();
}

export function deletePaletteStats(db: DB, ids: readonly number[]) {
  return db.delete(settings).where(inArray(settings.key, ids.map(id => keyFor("palette", id))));
}
export function deletePickerStats(db: DB) {
  return db.delete(settings).where(sql`${settings.key} GLOB ${prefix + "*"}`);
}
export function restorePickerStats(db: DB, stats: PickerStats) {
  const rows = (["guide", "palette"] as const).flatMap(kind =>
    Object.entries(stats[kind]).map(([id, value]) => ({ key: keyFor(kind, id), value: JSON.stringify(value) })));
  const statements = [];
  for (let i = 0; i < rows.length; i += 100) statements.push(db.insert(settings).values(rows.slice(i, i + 100)));
  return statements;
}
