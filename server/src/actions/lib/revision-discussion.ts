import { and, desc, eq, inArray } from "drizzle-orm";
import { type Ctx, z } from "../../../../runtime/actions";
import * as schema from "../../schema";
import { commentOut } from "./run";

export const discussionSchema = z.object({
  head: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  omitted: z.number().int().nonnegative(),
  notes: z.array(z.object({
    id: z.number(), author: z.string(), body: z.string(), created_at: z.string(), truncated: z.boolean(),
  })),
  next_before: z.number().int().positive().nullable(),
});

type Note = { id: number; req_version: number };
export async function readRevisionDiscussions(ctx: Ctx, notes: Note[], options: { before?: number; full?: boolean } = {}) {
  const c = schema.annotationComments;
  const versionById = new Map(notes.map(n => [n.id, n.req_version]));
  const rows = notes.length ? await ctx.db<typeof schema>().select().from(c)
    .where(and(inArray(c.annotationId, [...versionById.keys()]), eq(c.kind, "note"))).orderBy(desc(c.id)) : [];
  const byNote = new Map<number, typeof rows>();
  for (const row of rows) if (versionById.get(row.annotationId) === row.reqVersion) {
    const thread = byNote.get(row.annotationId) ?? [];
    thread.push(row);
    byNote.set(row.annotationId, thread);
  }
  return Object.fromEntries(notes.map(note => {
    const thread = byNote.get(note.id) ?? [];
    const remaining = options.before === undefined ? thread : thread.filter(row => row.id < options.before!);
    const picked = remaining.slice(0, 3);
    const limit = options.full ? 10000 : 480;
    return [String(note.id), {
      head: thread[0]?.id ?? 0, total: thread.length, omitted: Math.max(0, remaining.length - picked.length),
      notes: picked.reverse().map(row => {
        const c = commentOut(row);
        return { id:c.id, author:c.author, body:c.body.slice(0,limit), created_at:c.created_at, truncated:c.body.length > limit };
      }),
      next_before: remaining.length > picked.length ? remaining[2]!.id : null,
    }];
  }));
}
