// 规划阶段的连贯与节奏检查动作。
import { eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import * as schema from "../schema";
import { BusinessError } from "./lib/audit";
import { checkContinuity, continuitySchema } from "./lib/continuity";
import { ensureSceneSlugs } from "./lib/scene";

export const continuityActions = {
  checkProjectContinuity: defineAction({
    readOnly: true,
    description: "检查规划衔接。报告时长比和停顿，仅按项目明确要求检查节奏。重复入场和装饰性光效按证据提示，允许有意的风格选择。结果同任务包 index.continuity。只读。",
    request: z.object({ project_id: z.number().int().positive() }),
    response: continuitySchema.extend({ fps: z.number() }),
    async handler(ctx, args) {
      const [project] = await ctx.db<typeof schema>().select().from(schema.projects).where(eq(schema.projects.id, args.project_id)).limit(1);
      if (!project) throw new BusinessError(`项目 #${args.project_id} 不存在`);
      const scenes = await ensureSceneSlugs(ctx, args.project_id);
      return { ...checkContinuity(scenes, project.fps, project.filmType, project.goal), fps: project.fps };
    },
  }),
} satisfies ActionsModule;
