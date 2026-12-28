import { asc, eq } from "drizzle-orm";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import { sceneResourcePlan, sceneResourceSchema, type SceneResourcePlan } from "../../../shared/scene-resources";
import * as schema from "../schema";
import { BusinessError } from "./lib/audit";
import { loadDesignUnits } from "./lib/design-unit-lookup";
import { presentResourcePlan, readResourceWorkflow, readSceneResourcePlans, scanSceneResources, workflowOptions } from "./lib/scene-resources";

const id = z.number().int().positive();
const resourceKey = sceneResourceSchema.shape.key;
const view = sceneResourcePlan.extend({ stale: z.boolean() });

async function getProjectScenes(ctx: Ctx, projectId: number) {
  const db = ctx.db<typeof schema>();
  const [project] = await db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).limit(1);
  if (!project) throw new BusinessError(`项目 #${projectId} 不存在`);
  const scenes = await db.select().from(schema.scenes).where(eq(schema.scenes.projectId, projectId))
    .orderBy(asc(schema.scenes.sortOrder), asc(schema.scenes.id));
  return { db, project, scenes };
}

export const sceneResourceActions = {
  listSceneResourcePlans: defineAction({
    readOnly: true,
    description: "查看视觉规划中已选的 Skill、能力、素材组件、备选和撤掉的条目，并列出可以整套指定的工作流。只读。",
    request: z.object({ project_id: id }),
    response: z.object({ plans: z.array(view), workflow: sceneResourceSchema.nullable(), workflow_options: z.array(sceneResourceSchema) }),
    async handler(ctx, { project_id }) {
      const { scenes } = await getProjectScenes(ctx, project_id);
      const [plans, workflow, library] = await Promise.all([
        readSceneResourcePlans(ctx, scenes), readResourceWorkflow(ctx, project_id), loadDesignUnits(ctx),
      ]);
      return {
        workflow, workflow_options: workflowOptions(library.units),
        plans: scenes.flatMap(scene => {
          const plan = plans.get(scene.id);
          return plan ? [presentResourcePlan(plan, scene)] : [];
        }),
      };
    },
  }),
  updateSceneResourcePlan: defineAction({
    description: "按保存的场景计划自动选用资源，可按全片或单场景扫描。select 锁定已验证选项或引用候选；dismiss 撤销并记住排除；restore 重新允许；workflow 指定完整工作流并暂停场景选用。动作不运行资源。",
    request: z.object({
      project_id: id,
      operation: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("scan"), scene_id: id.optional() }),
        z.object({ kind: z.literal("select"), scene_id: id, key: resourceKey }),
        z.object({ kind: z.literal("dismiss"), scene_id: id, key: resourceKey }),
        z.object({ kind: z.literal("restore"), scene_id: id, key: resourceKey }),
        z.object({ kind: z.literal("workflow"), key: resourceKey }),
        z.object({ kind: z.literal("release_workflow") }),
      ]),
    }),
    response: z.object({ processed: z.number().int().nonnegative(), selected: z.number().int().nonnegative(), workflow: sceneResourceSchema.nullable() }),
    async handler(ctx, { project_id, operation }) {
      const { db, project, scenes } = await getProjectScenes(ctx, project_id);
      const workflow = await readResourceWorkflow(ctx, project_id);
      function invalidate() { ctx.invalidateQueries(["scenes", "runs"]); }
      if (operation.kind === "workflow") {
        const { units } = await loadDesignUnits(ctx);
        const resource = workflowOptions(units).find(item => item.key === operation.key);
        if (!resource) throw new BusinessError("完整工作流不存在，请刷新后重新选择");
        const recordJson = JSON.stringify({ project_id, resource });
        await db.insert(schema.projectResourceWorkflows).values({ projectId: project_id, recordJson })
          .onConflictDoUpdate({ target: schema.projectResourceWorkflows.projectId, set: { recordJson } });
        invalidate();
        return { processed: 0, selected: 0, workflow: resource };
      }
      if (operation.kind === "release_workflow") {
        await db.delete(schema.projectResourceWorkflows).where(eq(schema.projectResourceWorkflows.projectId, project_id));
        invalidate();
        return { processed: 0, selected: 0, workflow: null };
      }
      if (workflow) throw new BusinessError(`本项目已指定「${workflow.title}」作为完整工作流，已暂停场景选用`);
      const targets = operation.scene_id === undefined ? scenes : scenes.filter(scene => scene.id === operation.scene_id);
      if (operation.scene_id !== undefined && !targets.length) throw new BusinessError("场景不存在或不属于该项目");
      if (!targets.length) return { processed: 0, selected: 0, workflow: null };
      const previous = await readSceneResourcePlans(ctx, targets);
      let plans: SceneResourcePlan[];
      if (operation.kind === "scan") {
        plans = await scanSceneResources(ctx, project, targets, previous);
      } else {
        const plan = previous.get(operation.scene_id);
        if (!plan) throw new BusinessError("请先扫描这个场景");
        if (operation.kind === "restore") {
          plan.dismissed = plan.dismissed.filter(item => item.key !== operation.key);
          plans = await scanSceneResources(ctx, project, targets, previous);
        } else {
          const item = [...plan.selected, ...plan.candidates].find(entry => entry.key === operation.key);
          if (!item) throw new BusinessError("该选项已不存在，请刷新场景");
          plan.candidates = plan.candidates.filter(entry => entry.key !== item.key);
          if (operation.kind === "dismiss") {
            if (!plan.dismissed.some(entry => entry.key === item.key)) plan.dismissed.push({ key: item.key, title: item.title });
            plan.selected = plan.selected.filter(entry => entry.key !== item.key);
          } else {
            if (presentResourcePlan(plan, targets[0]!).stale) throw new BusinessError("场景要求已更新，请重新扫描后选用");
            const [current] = await scanSceneResources(ctx, project, targets, previous);
            const confirmed = [...current!.selected, ...current!.candidates].find(entry => entry.key === item.key);
            if (!confirmed) throw new BusinessError("资源状态或可用版本已更新，请重新扫描");
            const reference = confirmed.status === "candidate";
            const replaces = (entry: SceneResourcePlan["selected"][number]) => entry.role === confirmed.role && entry.kind === confirmed.kind &&
              (entry.selection === "reference") === reference;
            const replaced = plan.selected.filter(entry => entry.key !== confirmed.key && replaces(entry));
            plan.selected = plan.selected.filter(entry => entry.key !== confirmed.key && !replaces(entry));
            plan.candidates.unshift(...replaced.map(entry => sceneResourceSchema.parse(entry)));
            plan.selected.push({ ...confirmed, selection: reference ? "reference" : "locked" });
          }
          plans = [plan];
        }
      }
      const writes = plans.map(plan => {
        const recordJson = JSON.stringify(plan);
        return db.insert(schema.sceneResourcePlans).values({ sceneId: plan.scene_id, recordJson })
          .onConflictDoUpdate({ target: schema.sceneResourcePlans.sceneId, set: { recordJson } });
      });
      const [first, ...rest] = writes;
      if (first) await db.batch([first, ...rest]);
      invalidate();
      return { processed: plans.length, selected: plans.reduce((sum, plan) => sum + plan.selected.length, 0), workflow: null };
    },
  }),
} satisfies ActionsModule;
