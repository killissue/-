import { and, eq } from "drizzle-orm";
import { defineAction, z, type ActionsModule, type Ctx } from "../../../runtime/actions";
import {
  directorNoteSchema, directorReferencePointerSchema, directorReferenceSchema, parsedDirectorReference, sameDirectorSource,
  snapshotDirectorReference, type DirectorReferencePointer,
} from "../../../shared/director-reference";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { readStoryStage } from "./story-stage";

export async function resolveDirectorReference(ctx: Ctx, projectId: number, source: DirectorReferencePointer) {
  const { revision, stage } = await readStoryStage(ctx, projectId);
  if (revision !== source.revision) throw new BusinessError("剧情影棚修订已变化，重新选择已保存的导演数据");
  return snapshotDirectorReference(stage, source);
}

const positiveId = z.number().int().positive();
export const directorReferenceActions = {
  setSceneDirectorReference: defineAction({
    description: "在同项目分镜卡保存已保存的剧情影棚版本、秒位及可选对象快照，附分镜批注。省略 director_source 保留原引用、传 null 移除；省略 note 保留原批注。原分镜、时长与镜头内容不变。",
    request: z.strictObject({ project_id: positiveId, scene_id: positiveId, director_source: directorReferencePointerSchema.nullable().optional(), note: directorNoteSchema.optional() }),
    response: z.object({ id: positiveId, director_reference: directorReferenceSchema.optional(), director_note: directorNoteSchema.optional() }),
    handler: (ctx, args) => audited(ctx, { module: "scene", action: "保存分镜导演数据", targetType: "scene", targetId: args.scene_id }, async () => {
      const db = ctx.db<typeof schema>(), table = schema.scenes;
      const where = and(eq(table.projectId, args.project_id), eq(table.id, args.scene_id));
      const [row] = await db.select({ raw: table.directorReferenceJson, note: table.directorNote }).from(table).where(where);
      if (!row) throw new BusinessError("该分镜不属于当前项目，未保存导演数据");
      const previous = parsedDirectorReference(row.raw);
      const next = args.director_source === undefined ? previous : args.director_source === null ? undefined
        : previous && sameDirectorSource(previous, args.director_source) ? previous
        : await resolveDirectorReference(ctx, args.project_id, args.director_source);
      const raw = next ? JSON.stringify(next) : "";
      const note = args.note ?? row.note;
      if (raw !== row.raw || note !== row.note) {
        const [updated] = await db.update(table).set({
          directorReferenceJson: raw, directorNote: note, updatedAt: new Date(),
        }).where(and(where, eq(table.directorReferenceJson, row.raw), eq(table.directorNote, row.note))).returning({ id: table.id });
        if (!updated) throw new BusinessError("分镜引用已变化，请刷新后重试");
        ctx.invalidateQueries();
      }
      return { id: args.scene_id, director_reference: next, director_note: note || undefined };
    }, result => ({ detail: result.director_reference ? "保留影棚 r" + result.director_reference.revision + " 的快照" : "未关联影棚数据" })),
  }),
} satisfies ActionsModule;
