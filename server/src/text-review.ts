import { and, desc, eq, lt } from "drizzle-orm";
import { defineAction, z, type Ctx } from "../../runtime/actions";
import { hasTextReferences, locateTextAnchor, normalizeScript, textNoteOperationSchema, textNoteStateSchema, textRangeSchema, textReferenceInputSchema, textReviewSchema, type ParagraphMark } from "../../shared/text-review";
import { scriptParagraphs } from "../../shared/script-paragraphs";
import { diffScriptParagraphs } from "../../shared/script-paragraph-changes";
import { anchorFor, insertTextNote, resolveTextReferences } from "./actions/lib/text-notes";
import { appliedScriptParagraphs, readDesignLatest } from "./design-space";
import * as schema from "./schema";

const projectArg = z.object({ project_id: z.number().int().positive() });
const id = z.number().int().positive();

function latest(ctx: Ctx, projectId: number) {
  return ctx.db<typeof schema>().select().from(schema.projectVersions).where(eq(schema.projectVersions.projectId, projectId))
    .orderBy(desc(schema.projectVersions.versionNo), desc(schema.projectVersions.id)).limit(1).get();
}
function olderVersion(ctx: Ctx, projectId: number, before: number) {
  return ctx.db<typeof schema>().select().from(schema.projectVersions)
    .where(and(eq(schema.projectVersions.projectId, projectId), lt(schema.projectVersions.versionNo, before)))
    .orderBy(desc(schema.projectVersions.versionNo), desc(schema.projectVersions.id)).limit(1).get();
}

export const textReviewActions = {
  getProjectTextReview: defineAction({
    description: "读取项目当前文案版本的文字批注、原始引用、确定性重定位结果，以及段落级的变更与应用状态标记（本地规则比对，不调用模型）。",
    request: projectArg, response: textReviewSchema,
    async handler(ctx, args) {
      const version = latest(ctx, args.project_id);
      if (!version) return { version: null, notes: [], paragraph_marks: [] };
      const script = normalizeScript(version.script);
      const rows = ctx.db<typeof schema>().select().from(schema.textReviewNotes).where(eq(schema.textReviewNotes.projectId, args.project_id))
        .orderBy(desc(schema.textReviewNotes.id)).all();
      const previous = olderVersion(ctx, args.project_id, version.versionNo);
      const currentParagraphs = scriptParagraphs(script);
      const diffs = diffScriptParagraphs(previous ? scriptParagraphs(normalizeScript(previous.script)) : [], currentParagraphs);
      const paragraph_marks: ParagraphMark[] = [];
      if (diffs.some(item => item.change)) {
        // Read view offsets use normalized LF. The saved design sources use offsets in the original script.
        const savedParagraphs = scriptParagraphs(version.script);
        const { state } = await readDesignLatest(ctx, args.project_id);
        const applied = appliedScriptParagraphs(state, args.project_id, version.versionNo, savedParagraphs);
        for (const [index, item] of diffs.entries()) {
          if (!item.change) continue;
          paragraph_marks.push({
            start: item.start, end: item.end,
            mark: `${item.change}${applied.has(savedParagraphs[index]!.start) ? "=" : "!"}`,
            source: item.source && previous ? { version: previous.versionNo, ...item.source } : null,
          });
        }
      }
      return { version: { id: version.id, number: version.versionNo }, notes: rows.map(row => {
        const note = textNoteStateSchema.parse(JSON.parse(row.stateJson));
        return { ...note, id: row.id, location: locateTextAnchor(note.anchor, script, version.id) };
      }), paragraph_marks };
    },
  }),
  createTextReviewNote: defineAction({
    description: "给当前正文选段添加批注或关联 Skill、设计资源，保存原始引用、前后文及版本。",
    request: projectArg.extend({ range: textRangeSchema, text: z.string().trim().max(4000).default(""),
      author: z.string().trim().min(1).max(80).default("用户"), references: textReferenceInputSchema.optional() }),
    response: z.object({ id }),
    handler(ctx, args) {
      const version = latest(ctx, args.project_id);
      if (!version) throw new Error("当前项目还没有可批注的文案版本");
      const refs = args.references && resolveTextReferences(ctx, args.references);
      const result = ctx.db<typeof schema>().transaction(tx =>
        insertTextNote(tx, args.project_id, version, args.range, args.text, args.author, refs));
      ctx.invalidateQueries();
      return result;
    },
  }),
  updateTextReviewNote: defineAction({
    description: "按文字批注修订追加回复、确认、重新挂接或更新关联资料。清空仅含关联且无讨论的选段记录时移除该记录。",
    request: projectArg.extend({ note_id: id, expected_revision: id, operation: textNoteOperationSchema }),
    response: z.object({ revision: id }),
    handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const filter = and(eq(schema.textReviewNotes.id, args.note_id), eq(schema.textReviewNotes.projectId, args.project_id));
      const row = db.select().from(schema.textReviewNotes).where(filter).get();
      if (!row) throw new Error("文字批注不存在或不属于当前项目");
      const state = textNoteStateSchema.parse(JSON.parse(row.stateJson));
      if (state.revision !== args.expected_revision) throw new Error("批注已有新版，请刷新后再操作");
      const op = args.operation;
      let detail: string;
      let remove = false;
      switch (op.kind) {
        case "reattach": {
          const version = latest(ctx, args.project_id);
          if (!version) throw new Error("当前项目还没有可批注的文案版本");
          state.anchor = anchorFor(op.range, version);
          detail = `重新挂接至文案 v${version.versionNo}`;
          break;
        }
        case "reply":
          state.replies.push({ body: op.body, author: op.author, at: new Date().toISOString() });
          detail = "追加回复";
          break;
        case "set_resolved":
          state.resolved = op.resolved;
          detail = op.resolved ? "确认已解决" : "重新打开";
          break;
        case "set_references": {
          const refs = resolveTextReferences(ctx, op.references, state.references);
          if (hasTextReferences(refs)) {
            state.references = refs;
            detail = "更新选段关联";
          } else {
            delete state.references;
            remove = !state.text && !state.replies.length;
            detail = "移除选段关联";
          }
          break;
        }
      }
      state.revision++;
      db.transaction(tx => {
        if (remove) tx.delete(schema.textReviewNotes).where(filter).run();
        else tx.update(schema.textReviewNotes).set({ stateJson: JSON.stringify(state) }).where(filter).run();
        tx.insert(schema.opLogs).values({ module: "annotation", action: "更新文字批注", targetType: "text_note", targetId: row.id,
          detail: `${detail} · 修订 ${state.revision}` }).run();
      });
      ctx.invalidateQueries();
      return { revision: state.revision };
    },
  }),
};
