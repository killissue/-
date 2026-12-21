import { styleStageSchema } from "../shared/stage-style";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

const code = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const field = z.string().trim().min(1).max(2000);
const packSchema = z.strictObject({
  id: code,
  entries: z.array(z.strictObject({
    key: code, previous_version_sha256: fingerprint.optional(),
    also_update_from_sha256: z.array(fingerprint).max(8).optional(),
    supersedes: z.array(z.strictObject({
      source_project: field, versions: z.array(fingerprint).min(1).max(8),
    })).max(8).optional(),
    status: z.enum(["candidate", "verified"]), style_stage:styleStageSchema.optional(), rule: field, why: field, check_text: field,
    triggers: z.array(z.string().trim().min(1).max(60)).min(1).max(20),
  })).min(1).max(50),
}).refine(({ entries }) => new Set(entries.map(item => item.key)).size === entries.length, "经验包条目标识重复");
type LessonSnapshot = Pick<z.infer<typeof packSchema>["entries"][number], "rule" | "why" | "check_text" | "triggers" | "style_stage"> & { id: number; status: string; source_project: string };

function contentHash({ rule, why, check_text, status, triggers, style_stage }: LessonSnapshot) {
  return createHash("sha256").update(JSON.stringify([rule, why, check_text, status, triggers, ...(style_stage ? [style_stage] : [])])).digest("hex");
}

type LessonCall = (name: string, args: unknown) => Promise<{ data: unknown }>;

// 随版本导入的经验包注册表：id 与 runtime/lesson-packs/<id> 目录同名；
// sourceLabel 与条目 key 组成 source_project（<label> · <packId>/<key>），是去重与来源定位的唯一身份。
const packs: readonly { id: string; sourceLabel: string; revision?: number }[] = [
  { id: "paper-archive-20261201", sourceLabel: "今日三条 / 一份数字，两张日期", revision: 3 },
  { id: "color-separation-20261201", sourceLabel: "多支成片 · 配色可辨识", revision: 3 },
  { id: "draft-rewrite-tide-engine", sourceLabel: "潮汐引擎 · 文案初稿改写", revision: 2 },
  { id: "ball-contact-visual-20261207", sourceLabel: "小球运动-01 · 画面可读性与触地", revision: 2 },
  { id: "visual-tension-20261207", sourceLabel: "今日简报 · 画面张力", revision: 2 },
  { id: "news-story-voice-20261207", sourceLabel: "今日新闻 · 首眼叙事与整段配音", revision: 2 },
  { id: "cross-scene-focus-20261212", sourceLabel: "原创短样 · 观潮跨场验证" },
  { id: "visual-element-shadows", sourceLabel: "画面元素 · 分层阴影" },
] as const;

export async function installBundledLessons(root: string, directory: string, call: LessonCall) {
  let existing: Map<string, LessonSnapshot[]> | null = null;
  for (const { id: packId, sourceLabel, revision } of packs) {
    const marker = resolve(directory, `lesson-pack-${packId}.json`);
    const imported = existsSync(marker);
    const revisionMarker = revision ? resolve(directory, `lesson-pack-${packId}-r${revision}.json`) : undefined;
    if (imported && (!revisionMarker || existsSync(revisionMarker))) continue;
    const path = resolve(root, "runtime", "lesson-packs", packId, "lessons.json");
    if (!existsSync(path)) continue;
    const pack = packSchema.parse(JSON.parse(readFileSync(path, "utf8")));
    if (pack.id !== packId) throw new Error("经验包标识与目录不一致");
    if (!existing) {
      const { lessons } = (await call("listLessons", {})).data as { lessons: LessonSnapshot[] };
      existing = new Map();
      for (const lesson of lessons) {
        const matches = existing.get(lesson.source_project) ?? [];
        matches.push(lesson);
        existing.set(lesson.source_project, matches);
      }
    }
    const source = (key: string) => `${sourceLabel} · ${pack.id}/${key}`;
    for (const { key, previous_version_sha256, also_update_from_sha256, supersedes, ...entry } of pack.entries) {
      const source_project = source(key);
      const matches = existing.get(source_project) ?? [];
      const [old] = matches;
      if (!old && !imported) {
        const next = { ...entry, source_project };
        const { id } = (await call("upsertLesson", next)).data as { id: number };
        existing.set(source_project, [{ ...next, id }]);
      } else if (matches.length === 1 && old && [previous_version_sha256, ...(also_update_from_sha256 ?? [])].includes(contentHash(old))) {
        const next = { ...entry, source_project, id: old.id };
        await call("upsertLesson", next);
        existing.set(source_project, [next]);
      }
      // 只在合并目标存在且内容准确时，清理同来源、未被本机更改的旧条目。
      const target = existing.get(source_project) ?? [];
      const [current] = target;
      if (target.length !== 1 || !current || contentHash(current) !== contentHash({ ...entry, source_project, id: current.id })) continue;
      for (const retired of supersedes ?? []) {
        if (retired.source_project === source_project) continue;
        const candidates = existing.get(retired.source_project) ?? [];
        const [candidate] = candidates;
        if (candidates.length !== 1 || !candidate || !retired.versions.includes(contentHash(candidate))) continue;
        await call("deleteLesson", { id: candidate.id });
        existing.delete(retired.source_project);
      }
    }
    // 修订只原位更新精确命中旧版本且未编辑的条目，不恢复已删条目。
    if (!imported) writeFileSync(marker, JSON.stringify({ id: pack.id, applied_at: new Date().toISOString() }) + "\n");
    if (revisionMarker) writeFileSync(revisionMarker, JSON.stringify({ id: pack.id, revision }) + "\n");
  }
}
