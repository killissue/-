import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { readdirSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import * as schema from "../server/src/schema";
import type { LocalDatabase } from "./actions";

export function openDatabase(dataDirectory: string, migrationDirectory: string) {
  dataDirectory = resolve(dataDirectory);
  if (!existsSync(dataDirectory)) mkdirSync(dataDirectory, { recursive: true });
  const databasePath = resolve(dataDirectory, "app.db");
  const raw = new Database(databasePath, { create: true, strict: true });
  raw.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  raw.exec("CREATE TABLE IF NOT EXISTS __local_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  const applied = new Set(raw.query("SELECT name FROM __local_migrations").all().map((r) => (r as { name: string }).name));
  const pending = readdirSync(migrationDirectory).filter((f) => /^\d+.*\.sql$/.test(f) && !applied.has(f)).sort();
  if (applied.size && pending.length) {
    if (!existsSync(resolve(dataDirectory, "backups"))) mkdirSync(resolve(dataDirectory, "backups"), { recursive: true });
    const backupPath = resolve(dataDirectory, "backups", `before-migration-${Date.now()}.db`);
    raw.query("VACUUM INTO ?").run(backupPath);
  }
  for (const migration of pending) {
    raw.transaction(() => {
      raw.exec(readFileSync(resolve(migrationDirectory, migration), "utf8"));
      raw.query("INSERT INTO __local_migrations (name, applied_at) VALUES (?, ?)").run(migration, new Date().toISOString());
    })();
  }
  const orm = drizzle(raw, { schema });
  const db = Object.assign(orm, {
    async batch(statements: readonly unknown[]): Promise<unknown[]> {
      return raw.transaction(() => statements.map((statement) => {
        const query = statement as { run(): unknown };
        return query.run();
      }))();
    },
  }) as LocalDatabase<typeof schema>;
  return { raw, db, databasePath };
}

export function findImportFile(handoverDirectory: string): string | undefined {
  if (!existsSync(handoverDirectory)) return undefined;
  const file = readdirSync(handoverDirectory).find((f) => f.startsWith("02-") && f.endsWith(".json"));
  return file ? resolve(handoverDirectory, file) : undefined;
}
