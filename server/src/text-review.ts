import { favoriteFirst } from "../../shared/library-ranking.mjs";
import { and, desc, eq, lt } from "drizzle-orm";
import { defineAction, z, type Ctx } from "../../runtime/actions";
import { hasTextReferences, locateTextAnchor, locateTransition, normalizeScript, textNoteOperationSchema, textNoteStateSchema, textRangeSchema, textReferenceInputSchema, textReviewSchema, type ParagraphMark } from "../../shared/text-review";
import { customTransitionsSchema, paragraphBoundary, transitionIdSchema, transitionRegistryKey, transitionResources, transitionResourceSchema, transitionStatsKey, transitionStatsSchema } from "../../shared/script-transitions";
import { scriptParagraphs } from "../../shared/script-paragraphs";
import { diffScriptParagraphs } from "../../shared/script-paragraph-changes";
import { recordPickerUse } from "./actions/lib/picker-stats";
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

function customTransitions(ctx: Ctx) {
  const table = schema.settings;
  const row = ctx.db<typeof schema>().select().from(table).where(eq(table.key, transitionRegistryKey)).get();
  return customTransitionsSchema.parse(JSON.parse(row?.value ?? "[]"));
}

function readTransitionStats(ctx: Ctx) {
  const table = schema.settings;
  const row = ctx.db<typeof schema>().select().from(table).where(eq(table.key, transitionStatsKey)).get();
  return new Map(transitionStatsSchema.parse(JSON.parse(row?.value ?? "[]")).map(item=>[item.id,item]));
}
function saveTransitionStats(db: Pick<ReturnType<Ctx["db"]>, "insert">, values: Iterable<z.infer<typeof transitionStatsSchema>[number]>) {
  const value = JSON.stringify(transitionStatsSchema.parse([...values]));
  const table=schema.settings;
  db.insert(table).values({key:transitionStatsKey,value}).onConflictDoUpdate({target:table.key,set:{value}}).run();
}
export const textReviewActions = {
  getProjectTextReview: defineAction({
    description: "读取项目当前文案版本的文字批注、原始引用、确定性重定位结果，以及段落级的变更与应用状态标记（本地规则比对，不调用模型）。",
    request: projectArg, response: textReviewSchema,
    async handler(ctx, args) {
      const version = latest(ctx, args.project_id);
      const stats = readTransitionStats(ctx);
      const transition_resources = favoriteFirst([...transitionResources,...customTransitions(ctx)].map(resource=>({
        ...resource, favorite:stats.get(resource.id)?.favorite ?? false, uses:stats.get(resource.id)?.uses ?? 0,
      })), row=>row.favorite, (a,b)=>b.uses-a.uses);
      if (!version) return { version: null, notes: [], paragraph_marks: [], transition_resources };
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
      const states = rows.map(row => ({ ...textNoteStateSchema.parse(JSON.parse(row.stateJson)), id: row.id }));
      return {
        version: { id: version.id, number: version.versionNo },
        notes: states.filter(note => !note.transition).map(note => ({
          ...note, location: locateTextAnchor(note.anchor, script, version.id),
        })),
        paragraph_marks,
        transition_resources,
        transitions: states.flatMap(note => note.transition ? [{
          id: note.id, revision: note.revision, resource: note.transition.resource,
          boundary: locateTransition(note, script, version.id),
        }] : []),
      };
    },
  }),
  importScriptTransition: defineAction({
    description: "导入 v1 转场资源到本机独立转场目录，不会自动添加到正文。相同 ID 不可覆盖。",
    request: z.object({ resource: transitionResourceSchema }),
    response: z.object({ id: transitionIdSchema }),
    handler(ctx, { resource }) {
      const list = customTransitionsSchema.parse([...customTransitions(ctx), resource]);
      const value = JSON.stringify(list);
      const table = schema.settings;
      ctx.db<typeof schema>().insert(table).values({key: transitionRegistryKey, value})
        .onConflictDoUpdate({target: table.key, set: {value}}).run();
      ctx.invalidateQueries();
      return { id: resource.id };
    },
  }),
  setScriptTransitionFavorite: defineAction({
    description: "收藏或取消收藏转场资源；不影响使用计数和已有位置。",
    request: z.object({ id:transitionIdSchema, favorite:z.boolean() }),
    response: z.object({ id:transitionIdSchema }),
    handler(ctx, args) {
      if (![...transitionResources,...customTransitions(ctx)].some(row=>row.id===args.id)) throw new Error("转场资源不存在");
      const stats=readTransitionStats(ctx);
      stats.set(args.id,{id:args.id,favorite:args.favorite,uses:stats.get(args.id)?.uses ?? 0});
      saveTransitionStats(ctx.db<typeof schema>(),stats.values());
      ctx.invalidateQueries();
      return {id:args.id};
    },
  }),
  changeScriptTransition: defineAction({
    description: "在已保存文案的相邻段落之间放置或替换转场；expected 为 null 表示空位，否则须传读取时的转场 id 和 revision。用双段锚点定位，不修改正文。也可以按 id 和修订移除转场。",
    request: projectArg.extend({ version_id: id, operation: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("place"), left_start: z.number().int().nonnegative(),
        right_start: id, resource_id: transitionIdSchema, expected: z.object({ id, revision: id }).nullable() }),
      z.object({ kind: z.literal("remove"), id, expected_revision: id }),
    ]) }),
    response: z.object({ id }),
    handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const version = latest(ctx, args.project_id);
      if (!version || args.version_id !== version.id) throw new Error("正文版本已变化，请刷新后再添加转场");
      const op = args.operation;
      const script = normalizeScript(version.script);
      const rows = db.select().from(schema.textReviewNotes).where(eq(schema.textReviewNotes.projectId, args.project_id))
        .orderBy(desc(schema.textReviewNotes.id)).all();
      const records = rows.map(r => ({ id: r.id, state: textNoteStateSchema.parse(JSON.parse(r.stateJson)) })).filter(r => r.state.transition);
      if (op.kind === "remove") {
        const found = records.find(row => row.id === op.id);
        if (!found || found.state.revision !== op.expected_revision) throw new Error("转场已变化，请刷新");
        db.delete(schema.textReviewNotes).where(eq(schema.textReviewNotes.id, found.id)).run();
        ctx.invalidateQueries();
        return { id: found.id };
      }
      const resource = [...transitionResources, ...customTransitions(ctx)].find(item => item.id === op.resource_id);
      if (!resource) throw new Error("该转场资源不存在");
      const seam = paragraphBoundary(script, op.left_start, op.right_start);
      if (!seam) throw new Error("请把转场放到两个相邻段落之间");
      // 相邻性由段落边界验证；转场锚点不受人工文案选区的长度上限限制。
      const makeAnchor = (part: typeof seam.left) => anchorFor({
        start: part.start, end: part.end, version_id: version.id,
      }, version);
      const left = makeAnchor(seam.left);
      const right = makeAnchor(seam.right);
      const existing = records.filter(record => {
        const spot = locateTransition(record.state, script, version.id);
        return spot?.left_start === op.left_start && spot.right_start === op.right_start;
      });
      const previous = existing[0];
      if (op.expected === null ? previous !== undefined : previous?.id !== op.expected.id || previous.state.revision !== op.expected.revision) {
        throw new Error("转场已在另一个页面变更，请刷新后再操作");
      }
      if (previous?.state.transition?.resource.id === resource.id && existing.length === 1) return { id: previous.id };
      const next = textNoteStateSchema.parse({
        revision: (previous?.state.revision ?? 0) + 1, text: "", author: "用户", at: new Date().toISOString(),
        original: previous?.state.original ?? left, anchor: left, resolved: false, replies: [],
        transition: { resource, right },
      });
      const stats = previous?.state.transition?.resource.id !== resource.id ? readTransitionStats(ctx) : null;
      if (stats) {
        const old = stats.get(resource.id);
        stats.set(resource.id, {id:resource.id,favorite:old?.favorite ?? false,uses:Math.min(Number.MAX_SAFE_INTEGER,(old?.uses ?? 0)+1)});
      }
      const result = db.transaction(tx => {
        if (stats) saveTransitionStats(tx,stats.values());
        const stateJson = JSON.stringify(next);
        if (previous) {
          tx.update(schema.textReviewNotes).set({ stateJson }).where(eq(schema.textReviewNotes.id, previous.id)).run();
          for (const row of existing.slice(1)) tx.delete(schema.textReviewNotes).where(eq(schema.textReviewNotes.id, row.id)).run();
          return previous.id;
        }
        return tx.insert(schema.textReviewNotes).values({ projectId: args.project_id, stateJson })
          .returning({ id: schema.textReviewNotes.id }).get()!.id;
      });
      ctx.invalidateQueries();
      return { id: result };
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
      if (state.transition) throw new Error("请用转场入口修改该记录");
      if (state.revision !== args.expected_revision) throw new Error("批注已有新版，请刷新后再操作");
      const op = args.operation;
      let detail: string;
      let remove = false;
      let newGuides: string[] = [];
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
          const old = new Set(state.references?.guides?.map(guide => guide.id));
          newGuides = (refs.guides ?? []).map(guide => guide.id).filter(id => !old.has(id));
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
        recordPickerUse(tx, "guide", newGuides);
        tx.insert(schema.opLogs).values({ module: "annotation", action: "更新文字批注", targetType: "text_note", targetId: row.id,
          detail: `${detail} · 修订 ${state.revision}` }).run();
      });
      ctx.invalidateQueries();
      return { revision: state.revision };
    },
  }),
};
