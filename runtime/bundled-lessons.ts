import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

const code = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);
const field = z.string().trim().min(1).max(2000);
const packSchema = z.strictObject({
  id: code,
  entries: z.array(z.strictObject({
    key: code, status: z.enum(["candidate", "verified"]), rule: field, why: field, check_text: field,
    triggers: z.array(z.string().trim().min(1).max(60)).min(1).max(20),
  })).min(1).max(50),
}).refine(({ entries }) => new Set(entries.map(item => item.key)).size === entries.length, "经验包条目标识重复");
const packId = "paper-archive-20261201";
type LessonCall = (name: string, args: unknown) => Promise<{ data: unknown }>;

export async function installBundledLessons(root: string, directory: string, call: LessonCall) {
  const marker = resolve(directory, `lesson-pack-${packId}.json`);
  if (existsSync(marker)) return;
  const path = resolve(root, "runtime", "lesson-packs", packId, "lessons.json");
  if (!existsSync(path)) return;
  const pack = packSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  if (pack.id !== packId) throw new Error("经验包标识与目录不一致");
  const source = (key: string) => `今日三条 / 一份数字，两张日期 · ${pack.id}/${key}`;
  const { lessons } = (await call("listLessons", {})).data as { lessons: { source_project: string }[] };
  const existing = new Set(lessons.map(lesson => lesson.source_project));
  for (const { key, ...entry } of pack.entries) {
    const source_project = source(key);
    if (!existing.has(source_project)) await call("upsertLesson", { ...entry, source_project });
  }
  // Only stamp on success. Interrupted imports dedupe by source identity on the next start.
  // Do not reinsert records the operator edited or removed after the first successful install.
  writeFileSync(marker, JSON.stringify({ id: pack.id, applied_at: new Date().toISOString() }) + "\n");
}
