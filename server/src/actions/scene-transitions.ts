import { asc, eq } from "drizzle-orm";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import { transitionIdSchema, transitionPickerResourceSchema, transitionResources } from "../../../shared/script-transitions";
import { scenes } from "../schema";
import { audited } from "./lib/audit";
import { okResponse } from "./lib/parse";
import { parseCarry } from "./lib/scene";
import { carryWithSceneTransitions, parseSceneTransitions, storedSceneTransitionSchema } from "./lib/scene-transitions";
import { customTransitions, readTransitionStats, saveTransitionStats, transitionPickerResources } from "./lib/transition-catalog";

const id = z.number().int().positive();
const boundary = { from_scene_id: id, to_scene_id: id };

function orderedScenes(ctx: Ctx, projectId: number) {
  return ctx.db().select({ id: scenes.id, carryJson: scenes.carryJson }).from(scenes)
    .where(eq(scenes.projectId, projectId)).orderBy(asc(scenes.sortOrder), asc(scenes.id)).all();
}

export const sceneTransitionActions = {
  listSceneTransitions: defineAction({
    readOnly: true,
    description: "读取转场资源，以及当前项目中按顺序相邻的场景之间已放置的转场。",
    request: z.object({ project_id: id }),
    response: z.object({ resources: z.array(transitionPickerResourceSchema), placements: z.array(storedSceneTransitionSchema.extend({ from_scene_id: id })) }),
    handler(ctx, { project_id }) {
      const rows = orderedScenes(ctx, project_id);
      return { resources: transitionPickerResources(ctx), placements: rows.flatMap((from, index) => {
        const transition = parseSceneTransitions(from.carryJson).find(item => item.to_scene_id === rows[index + 1]?.id);
        return transition ? [{ ...transition, from_scene_id: from.id }] : [];
      }) };
    },
  }),
  changeSceneTransition: defineAction({
    description: "仅在当前项目相邻两张场景卡之间放置、替换或移除转场。expected_revision 为 null 表示空位置，其他情况校验读取时的修订标记。",
    request: z.object({ project_id: id, operation: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("place"), ...boundary, resource_id: transitionIdSchema, expected_revision: z.uuid().nullable() }),
      z.object({ kind: z.literal("remove"), ...boundary, expected_revision: z.uuid() }),
    ]) }),
    response: okResponse,
    async handler(ctx, { project_id, operation }) {
      return audited(ctx, { module: "scene", action: "调整场景转场", targetType: "scene", targetId: operation.from_scene_id }, async () => {
        const rows = orderedScenes(ctx, project_id);
        const index = rows.findIndex(scene => scene.id === operation.from_scene_id);
        const from = rows[index];
        if (!from || rows[index + 1]?.id !== operation.to_scene_id) throw new Error("场景顺序已变化，请刷新后把转场放在相邻场景之间");
        const transitions = parseSceneTransitions(from.carryJson);
        const record = transitions.find(item => item.to_scene_id === operation.to_scene_id);
        if ((record?.revision ?? null) !== operation.expected_revision) throw new Error("转场已变更，请刷新后再操作");
        const next = transitions.filter(item => item.to_scene_id !== operation.to_scene_id);
        const stats = readTransitionStats(ctx);
        if (operation.kind === "place") {
          const resource = [...transitionResources, ...customTransitions(ctx)].find(item => item.id === operation.resource_id);
          if (!resource) throw new Error("该转场资源不存在");
          if (record?.resource.id === resource.id) return { ok: true as const };
          next.push({ to_scene_id: operation.to_scene_id, revision: crypto.randomUUID(), resource });
          const old = stats.get(resource.id);
          stats.set(resource.id, { id: resource.id, favorite: old?.favorite ?? false, uses: Math.min(Number.MAX_SAFE_INTEGER, (old?.uses ?? 0) + 1) });
        }
        ctx.db().transaction(tx => {
          tx.update(scenes).set({ carryJson: carryWithSceneTransitions(parseCarry(from.carryJson), next), updatedAt: new Date() }).where(eq(scenes.id, from.id)).run();
          if (operation.kind === "place") saveTransitionStats(tx, stats.values());
        });
        ctx.invalidateQueries();
        return { ok: true as const };
      });
    },
  }),
} satisfies ActionsModule;
