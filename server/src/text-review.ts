import { and, desc, eq } from "drizzle-orm";
import { defineAction, z, type Ctx } from "../../runtime/actions";
import { hasTextReferences, locateTextAnchor, normalizeScript, textNoteOperationSchema, textNoteStateSchema, textRangeSchema, textReferenceInputSchema, textReviewSchema } from "../../shared/text-review";
import { anchorFor, insertTextNote, resolveTextReferences } from "./actions/lib/text-notes";
import * as schema from "./schema";

const projectArg = z.object({ project_id: z.number().int().positive() });
const id = z.number().int().positive();

function latest(ctx: Ctx, projectId: number) {
  return ctx.db<typeof schema>().select().from(schema.projectVersions).where(eq(schema.projectVersions.projectId, projectId))
    .orderBy(desc(schema.projectVersions.versionNo), desc(schema.projectVersions.id)).limit(1).get();
}

export const textReviewActions = {
  getProjectTextReview: defineAction({
    description: "读取项目当前文案版本的文字批注、原始引用和确定性重定位结果。",
    request: projectArg, response: textReviewSchema,
    handler(ctx, args) {
      const version = latest(ctx, args.project_id);
      if (!version) return { version: null, notes: [] };
      const script = normalizeScript(version.script);
      const rows = ctx.db<typeof schema>().select().from(schema.textReviewNotes).where(eq(schema.textReviewNotes.projectId, args.project_id))
        .orderBy(desc(schema.textReviewNotes.id)).all();
      return { version: { id: version.id, number: version.versionNo }, notes: rows.map(row => {
        const note = textNoteStateSchema.parse(JSON.parse(row.stateJson));
        return { ...note, id: row.id, location: locateTextAnchor(note.anchor, script, version.id) };
      }) };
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
