import type { Ctx } from "../../../../runtime/actions";
import * as schema from "../../schema";
import { fitsLessonFormat } from "../../../../shared/lesson-format.mjs";
import { ordinaryLessons, matchLessonsForScenes } from "./task-pack";
import { parseFormats } from "./scene";
import { parseStringArray } from "./parse";

// 经验召回的唯一实现（DU-003）：项目级想象池与执行单双池共用同一套匹配，
// resource_push 推的冻结经验与双池召回互相可见（also_pushed 标注同源）。
export type LessonRecallItem = { id: number; rule: string; matchedBy: string[]; also_pushed?: boolean };
export type LessonRecall = {
  eligible: number;
  excluded: { format: number; failed: number };
  items: LessonRecallItem[];
};

export function recallLessons(
  ctx: Ctx,
  project: typeof schema.projects.$inferSelect,
  corpus: string,
  pushedLessonIds: ReadonlySet<number> = new Set(),
): LessonRecall {
  const rows = ordinaryLessons(ctx.db<typeof schema>().select().from(schema.lessons).all(), project.stageStyleJson);
  const byId = new Map(rows.map(row => [row.id, row]));
  const formats = parseFormats(project.formatsJson);
  const { lessons, knownFailures } = matchLessonsForScenes([], rows, corpus);
  const eligible = lessons.filter(l => fitsLessonFormat(l.rule, parseStringArray(byId.get(l.id)!.triggersJson), formats));
  return {
    eligible: eligible.length,
    excluded: { format: lessons.length - eligible.length, failed: knownFailures.length },
    items: eligible.slice(0, 5).map(({ id, rule, matchedBy }) => ({
      id, rule: rule.slice(0, 300), matchedBy: matchedBy.slice(0, 5),
      ...(pushedLessonIds.has(id) ? { also_pushed: true } : {}),
    })),
  };
}
