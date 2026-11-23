// 规划阶段的连贯与节奏检查动作。
import { eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import * as schema from "../schema";
import { BusinessError } from "./lib/audit";
import { checkContinuity, continuitySchema } from "./lib/continuity";
import { ensureSceneSlugs } from "./lib/scene";

export const continuityActions = {
  checkProjectContinuity: defineAction({
    description: "按场景顺序检查项目规划的连贯与节奏：每个交接处是否写了衔接（上一场的 carry.out 或下一场的 carry.in），衔接覆盖率；有时长的场景里最长与最短相差几倍（少于 4 倍提示节奏偏平）；有没有计划的静止段落（至少一场 carry.hold_frames 不少于 0.5 秒）。同时从图层入场、运镜和场景文字直接算出 AI 痕迹（tells：进场雷同、文字同一种出现、每镜都推近、结尾标志定格、光晕粒子填画面；特效分寸为克制的项目类型更严），每条指向 core 的惯性标准，有理由保留时用 recordStandardOverride 写明。只提示，不阻止生成任务包或执行单；同样的结果写进任务包 index.continuity。只读。",
    request: z.object({ project_id: z.number().int().positive() }),
    response: continuitySchema.extend({ fps: z.number() }),
    async handler(ctx, args) {
      const [project] = await ctx.db<typeof schema>().select().from(schema.projects).where(eq(schema.projects.id, args.project_id)).limit(1);
      if (!project) throw new BusinessError(`项目 #${args.project_id} 不存在`);
      const scenes = await ensureSceneSlugs(ctx, args.project_id);
      return { ...checkContinuity(scenes, project.fps, project.filmType), fps: project.fps };
    },
  }),
} satisfies ActionsModule;
