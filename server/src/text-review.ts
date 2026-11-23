import { and, desc, eq } from "drizzle-orm";
import { defineAction, z, type Ctx } from "../../runtime/actions";
import { locateTextAnchor, normalizeScript, textNoteOperationSchema, textNoteStateSchema, textRangeSchema, textReviewSchema, type TextRange } from "../../shared/text-review";
import * as schema from "./schema";

const projectArg = z.object({ project_id: z.number().int().positive() });
const id = z.number().int().positive();

function anchorFor(range: TextRange, version: typeof schema.projectVersions.$inferSelect) {
  const script = normalizeScript(version.script);
  const quote = script.slice(range.start, range.end);
  if (version.id !== range.version_id) throw new Error("正文已有新版，请重新选择文字");
  if (range.end > script.length || !quote.trim()) throw new Error("请选择正文中有效的文字范围");
  return { ...range, version_no: version.versionNo, quote,
    before: script.slice(Math.max(0, range.start - 32), range.start), after: script.slice(range.end, range.end + 32) };
}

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
    description: "在项目的当前已保存正文上建立范围批注，保存原始引用、前后文及版本。",
    request: projectArg.extend({ range: textRangeSchema, text: z.string().trim().min(1).max(4000), author: z.string().trim().min(1).max(80).default("用户") }),
    response: z.object({ id }),
    handler(ctx, args) {
      const version = latest(ctx, args.project_id);
      if (!version) throw new Error("当前项目还没有可批注的文案版本");
      const anchor = anchorFor(args.range, version);
      const state = textNoteStateSchema.parse({ revision: 1, text: args.text, author: args.author, at: new Date().toISOString(),
        original: anchor, anchor, resolved: false, replies: [] });
      const result = ctx.db<typeof schema>().transaction(tx => {
        const row = tx.insert(schema.textReviewNotes).values({ projectId: args.project_id, stateJson: JSON.stringify(state) })
          .returning({ id: schema.textReviewNotes.id }).get();
        if (!row) throw new Error("文字批注写入失败");
        tx.insert(schema.opLogs).values({ module: "annotation", action: "新建文字批注", targetType: "text_note", targetId: row.id,
          detail: `项目 #${args.project_id} · 文案 v${version.versionNo}` }).run();
        return row;
      });
      ctx.invalidateQueries();
      return result;
    },
  }),
  updateTextReviewNote: defineAction({
    description: "按文字批注修订追加回复、确认或重新挂接，保留最初的文案版本与引用。",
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
      }
      state.revision++;
      db.transaction(tx => {
        tx.update(schema.textReviewNotes).set({ stateJson: JSON.stringify(state) }).where(filter).run();
        tx.insert(schema.opLogs).values({ module: "annotation", action: "更新文字批注", targetType: "text_note", targetId: row.id,
          detail: `${detail} · 修订 ${state.revision}` }).run();
      });
      ctx.invalidateQueries();
      return { revision: state.revision };
    },
  }),
};
