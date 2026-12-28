import { masterPolicy } from "../../../../shared/master-review.mjs";
import { sketchRenderFrames } from "../../../../shared/sketch-playback";
import basicElementMotion from "../../../../shared/basic-element-motion-default.json";
// 由 server/src/actions.ts 原样迁出（拆分第 5 组，2026-11-22），逻辑未改。
import { desc, eq } from "drizzle-orm";
import { defineAction, z } from "../../../../runtime/actions";
import { sketchDocumentSchema, sketchSubmissionSchema } from "../../../../shared/design-sketch";
import { designId } from "../../../../shared/design-space";
import { parseRunSteps, runStepsSchema, stepPlanSchema, stepStatusSchema } from "../../../../shared/execution";
import { readDesignSketch } from "../../design-space";
import * as schema from "../../schema";
import { audited } from "../lib/audit";
import { getRunRow, parseRunBatches, runOutputSchema, runPurpose } from "../lib/run";


export const sketchRunActions = {
  queueSketchRender: defineAction({
    description: "先用 listSketches 获取 render_args。将指定草图版本冻结交给 Codex，在同项目建立独立的草图输出执行单。相同版本重复提交返回原目标。",
    request: z.object({
      project_id: z.number().int().positive(), sketch_id: designId, design_revision: z.number().int().positive(),
    }),
    response: z.object({ run_id: z.number(), key: stepPlanSchema.shape.key, reused: z.boolean() }),
    async handler(ctx, args): Promise<{run_id:number;key:string;reused:boolean}> {
      const { sketch, ...request } = await readDesignSketch(ctx, args.project_id, args.sketch_id, args.design_revision);
      if (!sketch.keyframes.some(frame => frame.shapes.length)) throw new Error("指定草图修订 "+args.design_revision+" 没有元素，无法渲染；用 listSketches 获取当前可渲染版本的 render_args");
      const db = ctx.db<typeof schema>();
      const runs = await db.select().from(schema.runs).where(eq(schema.runs.projectId, args.project_id)).orderBy(desc(schema.runs.id));
      for (const run of runs) {
        const prior = parseRunSteps(run.stepsJson).find(step => step.sketch_request?.sketch_id === args.sketch_id &&
          step.sketch_request.design_revision === args.design_revision);
        if (prior && run.status !== "failed") return { run_id:run.id, key:prior.key, reused:true };
      }
      return audited(ctx, { module:"run", action:"提交草图渲染", targetType:"run", targetId:null }, async () => {
        const key = `sketch-${crypto.randomUUID()}`;
        const now = new Date();
        const note = `用户提交 ${request.keyframe_count} 张关键帧 · 草图修订 ${request.design_revision}。用 getSketchRenderRequest 读取冻结草图。`;
        const steps = runStepsSchema.parse([{
          key, title:`渲染草图 · ${request.title}`, tool:"Codex", sketch_request:request, note,
          updates:[{at:now.toISOString(),status:"pending",tool:"Codex",note}], updated_at:now.toISOString(),
        }]);
        const [row] = await db.insert(schema.runs).values({projectId:args.project_id, title:`草图输出 · ${request.title}`,
          taskPackJson:JSON.stringify({purpose:"sketch",check_scope:"run",checks:[],master_review:masterPolicy,
            basic_element_motion:basicElementMotion,
            project:{id:args.project_id,goal:"按用户提交的草图版本制作预演"},
            scenes:[{id:"sketch",title:request.title,dur:sketchRenderFrames(sketch)}],fps:sketch.fps,sketch_editable_frames:sketch.frames}),
          stepsJson:JSON.stringify(steps),updatedAt:now}).returning({id:schema.runs.id});
        if (!row) throw new Error("无法建立草图输出执行单");
        ctx.invalidateQueries();
        return {run_id:row.id,key,reused:false};
      }, result => ({targetId:result.run_id,detail:`${request.title} · 修订 ${request.design_revision}`}));
    },
  }),

  getSketchRenderRequest: defineAction({
    readOnly: true,
    description: "按执行单与小目标读取提交时冻结的关键帧草图。坐标为画面百分比，锁定项需在渲染中保留。",
    request: z.object({run_id:z.number().int().positive(),key:stepPlanSchema.shape.key}),
    response: sketchSubmissionSchema.extend({sketch:sketchDocumentSchema}),
    async handler(ctx,args) {
      const run = await getRunRow(ctx,args.run_id);
      const request = parseRunSteps(run.stepsJson).find(step => step.key === args.key)?.sketch_request;
      if (!request) throw new Error("小目标没有草图渲染请求");
      return readDesignSketch(ctx,run.projectId,request.sketch_id,request.design_revision);
    },
  }),

  listSketchRenders: defineAction({
    readOnly: true,
    description: "列出同项目某张草图的最近输出及对应冻结版本。",
    request: z.object({project_id:z.number().int().positive(),sketch_id:designId}),
    response: z.object({renders:z.array(z.object({run_id:z.number(),revision:z.number(),status:stepStatusSchema,
      output:runOutputSchema.nullable()}))}),
    async handler(ctx,args) {
      const runs = await ctx.db<typeof schema>().select().from(schema.runs)
        .where(eq(schema.runs.projectId,args.project_id)).orderBy(desc(schema.runs.id));
      return {renders:runs.flatMap(run => {
        if (runPurpose(run.taskPackJson) !== "sketch") return [];
        const step = parseRunSteps(run.stepsJson).find(item => item.sketch_request?.sketch_id === args.sketch_id);
        if (!step?.sketch_request) return [];
        const output = parseRunBatches(run.batchesJson).at(-1)?.outputs.find(item => /\.(mp4|webm)$/i.test(item.ref));
        return [{run_id:run.id,revision:step.sketch_request.design_revision,status:run.status==="failed" ? "failed" as const : step.status,output:output ?? null}];
      }).slice(0,10)};
    },
  }),
};
