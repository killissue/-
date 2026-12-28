import { inArray } from "drizzle-orm";
import { type Ctx, type LocalDatabase } from "../../../../runtime/actions";
import { manuscriptSkill } from "../../../../shared/skill-kind";
import { hasTextReferences, normalizeScript, textNoteStateSchema, type TextRange, type TextReferenceInput, type TextReferences } from "../../../../shared/text-review";
import * as schema from "../../schema";
import { findGuide } from "../../guides";
import { isCoreReviewSlug } from "./capability";
import { recordPickerUse } from "./picker-stats";
import { resolveAnnotationResources } from "../design-library";

type ReviewVersion = Pick<typeof schema.projectVersions.$inferSelect, "id" | "versionNo" | "script">;

export function anchorFor(range: TextRange, version: ReviewVersion) {
  const script = normalizeScript(version.script);
  const quote = script.slice(range.start, range.end);
  if (version.id !== range.version_id) throw new Error("正文已有新版，请重新选择文字");
  if (range.end > script.length || !quote.trim()) throw new Error("请选择正文中有效的文字范围");
  return { ...range, version_no: version.versionNo, quote,
    before: script.slice(Math.max(0, range.start - 32), range.start), after: script.slice(range.end, range.end + 32) };
}

export function resolveTextReferences(ctx: Ctx, input: TextReferenceInput, previous?: TextReferences): TextReferences {
  const slugs = [...new Set(input.skill_slugs)];
  const known = new Map(previous?.skills.map(skill => [skill.slug, skill]));
  const missing = slugs.filter(slug => !known.has(slug));
  if (missing.length) {
    const table = schema.capabilities;
    const rows = ctx.db<typeof schema>().select({ slug: table.slug, name: table.name, kind: table.kind })
      .from(table).where(inArray(table.slug, missing)).all();
    for (const { slug, name, kind } of rows) {
      if (!isCoreReviewSlug(slug) && manuscriptSkill({kind,slug})) known.set(slug, { slug, name: name.trim() || slug });
    }
  }
  const guideIds = [...new Set(input.guide_ids ?? previous?.guides?.map(guide => guide.id) ?? [])];
  return {
    ...(guideIds.length ? { guides: guideIds.map(id => {
      const guide = findGuide(id);
      if (!guide) throw new Error(`参考指南「${id}」不存在，请重新选择`);
      return { id, title: guide.title, path: `guides/${id}.md` };
    }) } : {}),
    skills: slugs.map(slug => {
      const skill = known.get(slug);
      if (!skill) throw new Error(`Skill「${slug}」不存在或分类有变，请重新选择`);
      return skill;
    }),
    design_resources: resolveAnnotationResources(ctx.paths.library, input.design_resource_ids, previous?.design_resources, ctx.paths.data),
  };
}

export function insertTextNote(db: Pick<LocalDatabase<typeof schema>, "insert">,
  projectId: number, version: ReviewVersion, range: TextRange, text: string, author: string, references?: TextReferences) {
  const anchor = anchorFor(range, version);
  const linked = hasTextReferences(references);
  if (!text.trim() && !linked) throw new Error("请填写批注或选择参考指南、Skill、设计资源");
  const state = textNoteStateSchema.parse({
    revision: 1, text, author, at: new Date().toISOString(),
    original: anchor, anchor, resolved: false, replies: [],
    ...(linked ? { references } : {}),
  });
  const row = db.insert(schema.textReviewNotes).values({ projectId, stateJson: JSON.stringify(state) })
    .returning({ id: schema.textReviewNotes.id }).get();
  if (!row) throw new Error("文字批注写入失败");
  recordPickerUse(db, "guide", references?.guides?.map(guide => guide.id) ?? []);
  db.insert(schema.opLogs).values({ module: "annotation", action: text.trim() ? "新建文字批注" : "关联文案选段",
    targetType: "text_note", targetId: row.id, detail: `项目 #${projectId} · 文案 v${version.versionNo}` }).run();
  return row;
}
