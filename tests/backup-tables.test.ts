import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { BACKUP_RECORD_TABLES, LEGACY_BACKUP_TABLES, UNBACKED_TABLES } from "../server/src/actions/lib/backup-tables";

const root = resolve(import.meta.dir, "..");
let app: Awaited<ReturnType<typeof createApplication>>;
beforeAll(async () => { app = await createApplication(root, mkdtempSync(resolve(root, "work/backup-tables-")), false); });
afterAll(() => { app.reader.raw.close(); app.raw.close(); });

test("every database table is registered for backup, handled as a legacy table, or explicitly not backed up", () => {
  const tables = (app.raw.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(row => row.name).sort();
  const registered = BACKUP_RECORD_TABLES.map(table => table.table);
  const known = new Set([...registered, ...LEGACY_BACKUP_TABLES, ...UNBACKED_TABLES]);
  const missing = tables.filter(name => !known.has(name));
  const stale = [...known].filter(name => !tables.includes(name));
  expect({ missing, stale }).toEqual({ missing: [], stale: [] });
  expect(new Set(registered).size).toBe(registered.length);
  expect(registered.filter(name => LEGACY_BACKUP_TABLES.includes(name))).toEqual([]);
  const keys = BACKUP_RECORD_TABLES.map(table => table.key);
  expect(new Set(keys).size).toBe(keys.length);
});

test("every registered table appears in the export and an export imports back unchanged", async () => {
  const exported = JSON.parse(((await app.call("exportAll", { include_logs: false })).data as { json: string }).json) as Record<string, unknown>;
  for (const table of BACKUP_RECORD_TABLES) expect(Array.isArray(exported[table.key])).toBe(true);
  const restored = await createApplication(root, mkdtempSync(resolve(root, "work/backup-tables-restored-")), false);
  try {
    await restored.call("importAll", { json: JSON.stringify(exported) });
    const again = JSON.parse(((await restored.call("exportAll", { include_logs: false })).data as { json: string }).json) as Record<string, unknown>;
    for (const table of BACKUP_RECORD_TABLES) expect(again[table.key]).toEqual(exported[table.key]);
    const broken = { ...exported, runModes: "not an array" };
    await expect(restored.call("importAll", { json: JSON.stringify(broken) })).rejects.toThrow("runModes 必须是数组");
  } finally { restored.reader.raw.close(); restored.raw.close(); }
});
