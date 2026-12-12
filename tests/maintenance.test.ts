import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { createApplication } from "../runtime/application";

const root = resolve(import.meta.dir, "..");

test("published migration files are unchanged and every migration is recorded", () => {
  const recorded = (JSON.parse(readFileSync(resolve(import.meta.dir, "fixtures/migration-hashes.json"), "utf8")) as { migrations: Record<string, string> }).migrations;
  const dir = resolve(root, "drizzle");
  const files = readdirSync(dir).filter(name => /^\d+.*\.sql$/.test(name)).sort();
  const current = Object.fromEntries(files.map(name => [name, createHash("sha256").update(readFileSync(resolve(dir, name), "utf8").replace(/\r\n/g, "\n")).digest("hex")]));
  expect(Object.keys(current)).toEqual(Object.keys(recorded).sort());
  const changed = files.filter(name => current[name] !== recorded[name]);
  expect(changed).toEqual([]);
});

test("server action helper modules have no circular imports", () => {
  const base = resolve(root, "server/src/actions");
  const files = [...readdirSync(base).filter(name => name.endsWith(".ts")).map(name => resolve(base, name)),
    ...readdirSync(resolve(base, "lib")).filter(name => name.endsWith(".ts")).map(name => resolve(base, "lib", name))];
  const graph = new Map<string, string[]>();
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const deps = [...text.matchAll(/^import\s+(?!type\s)[^;]*?from\s+"(\.{1,2}\/[^"]+)";/gm)]
      .map(match => resolve(dirname(file), `${match[1]}.ts`)).filter(path => existsSync(path) && path.startsWith(resolve(base, "lib")));
    graph.set(file, deps);
  }
  const cycles: string[] = [];
  const visit = (node: string, path: string[]) => {
    if (path.includes(node)) { cycles.push([...path.slice(path.indexOf(node)), node].map(item => relative(base, item)).join(" → ")); return; }
    for (const next of graph.get(node) ?? []) visit(next, [...path, node]);
  };
  for (const file of files.filter(item => item.startsWith(resolve(base, "lib")))) visit(file, []);
  expect([...new Set(cycles)]).toEqual([]);
});

test("capability reconciliation runs once per data directory and is skipped on later starts", async () => {
  const directory = testDir("reconcile");
  const first = await createApplication(root, directory);
  first.reader.raw.close(); first.raw.close();
  const marker = resolve(directory, "capabilities-reconciled.json");
  expect(existsSync(marker)).toBe(true);
  const current = JSON.parse(readFileSync(marker, "utf8"));
  const fixtureTime = "2026-01-01T00:00:00.000Z";
  writeFileSync(marker, JSON.stringify({ ...current, reconciled_at: fixtureTime }));
  const second = await createApplication(root, directory);
  try {
    expect(JSON.parse(readFileSync(marker, "utf8"))).toEqual({ ...current, reconciled_at: fixtureTime });
    const notes = (second.raw.query("SELECT notes FROM capabilities WHERE slug = 'muse-file-distribution'").get() as { notes: string } | null)?.notes ?? "";
    expect(notes === "" || notes.includes("【Codex 本地部署】")).toBe(true);
  } finally { second.reader.raw.close(); second.raw.close(); }
});
