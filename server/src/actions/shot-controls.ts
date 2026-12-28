import { latest, writesEnabled, shotTarget } from "./lib/shot-journal";
import { checkSpan, checkedValues } from "../../../shared/live-preview";
import { digest, shotRuntime } from "../../../runtime/lib/shot-source.mjs";
import { defineAction, type Ctx, z } from "../../../runtime/actions";
import { parseTimeline } from "../../../shared/review-timeline";
import { shotAdapters,shotAdapterSchema,shotTitleSchema,shotFiniteIntervals } from "../../../shared/shot-adapters";
import { BusinessError } from "./lib/audit";
import { getRunRow } from "./lib/run";
import { hash, inspectShot, summarySchema } from "./lib/shot-controls";

const target=shotTarget;
const objectId=z.string().min(1).max(64);
const span=z.tuple([z.number().int(),z.number().int()]);
export const change=z.strictObject({...target,object_id:objectId,control:objectId,expected_revision:hash,
  timebase:z.literal("scene"),fps:z.number().int().positive(),span,
  variants:z.array(z.number().finite()).min(1).max(5),preserve:z.array(objectId).max(32),
  intent:z.string().trim().min(1).max(500),target:z.enum(["video","canvas"])});
export async function lookup(ctx:Ctx,args:{run_id:number;scene_id:string}) {
  const {taskPackJson,status}=await getRunRow(ctx,args.run_id);
  const canAdopt=writesEnabled()&&status!=="done"&&status!=="failed";
  const timeline=parseTimeline(taskPackJson);
  const scene=timeline.scenes.find(s=>s.id===args.scene_id);
  if(!scene) throw new BusinessError("冻结任务包没有指定场景");
  const inspected=await inspectShot(ctx.paths.root,JSON.parse(taskPackJson).shot_bindings,scene,timeline.fps);
  const origin=inspected.bound;
  const head=origin&&latest(ctx,args,origin.revision);
  if(!head||!origin)return {...inspected,origin,sequence:0,canAdopt};
  return {origin,canAdopt,sequence:head.sequence,summary:{...inspected.summary,revision:head.revision},
    bound:{...origin,revision:head.revision,values:head.values}};
}

export const shotControlActions={
  listShotControls: defineAction({
    readOnly: true,
    description:"按冻结镜头和可选对象读取可信 Canvas 参数、保留对象与镜内/全片帧区间。只读，未绑定或过期时不返回参数。",
    request:z.strictObject({...target,object_id:objectId.optional()}),
    response:summarySchema.extend({...target,sequence:z.number().optional(),can_adopt:z.boolean().optional(),adapter:shotAdapterSchema.optional(),title:shotTitleSchema.optional(),source_hash:hash.optional(),
      fps:z.number().optional(),global_span:span.optional(),scene_span:span.optional(),scene_objects:z.array(z.string()).optional(),
      controls:z.array(z.object({object_id:objectId,key:z.string(),label:z.string(),unit:z.string(),affects:z.array(z.string()),
        min:z.number(),max:z.number(),step:z.number(),initial:z.number(),value:z.number(),from:z.number().optional(),global_from:z.number().optional(),until:z.number().optional(),global_until:z.number().optional()}))}),
    async handler(ctx,args) {
      const {bound,summary,sequence,canAdopt}=await lookup(ctx,args);
      const identity={run_id:args.run_id,scene_id:args.scene_id};
      if(!bound)return {...identity,...summary,controls:[]};
      const {adapter,first_frame:start,frames,fps,source_hash}=bound;
      const info=shotAdapters[adapter];
      const controls=info.controls.filter(c=>(!args.object_id||c.object_id===args.object_id)&&
        !(adapter==="wind-title"&&[...bound.title!].length===1&&c.key==="overlap")).map(c=>({
        ...c,value:bound.values[c.key]!,...(c.from!==undefined&&{global_from:start+c.from}),...(c.until!==undefined&&{global_until:start+c.until})
      }));
      if(!controls.length)throw new BusinessError("object_id 没有独立参数，可选 "+summary.objects!.join("、"));
      return {...identity,...summary,sequence,can_adopt:canAdopt,adapter,...(bound.title!==undefined&&{title:bound.title}),source_hash,fps,scene_objects:info.objects,controls,
        global_span:[start,start+frames] as [number,number],scene_span:[0,frames] as [number,number],next:"planShotChange"};
    }
  }),
  planShotChange: defineAction({
    readOnly: true,
    description:"只读试改计划。按镜内半开区间检查冻结版本、候选、保留项及本机依赖。通过后把 execution 交给 scripts/live-preview.mjs，禁止直接写回。",
    request:change,
    response:z.object({
      status:z.enum(["blocked","unknown","checked"]),missing:z.array(z.string()),next:z.string(),
      global_span:span,frames_per_trial:z.number(),trial_count:z.number(),affects:z.array(z.string()),
      effect_span:span,unverified_spans:z.array(span).max(2),
      execution:z.object({shot_change:change,plan_hash:hash}).optional(),environment_hash:hash.optional(),
      preview:z.object({scene:shotAdapterSchema,title:shotTitleSchema.optional(),source_hash:hash,start:z.number(),end:z.number(),
        base:z.record(z.string(),z.number()),trials:z.array(z.record(z.string(),z.number()))}).optional()
    }),
    async handler(ctx,args) {
      const {summary,bound}=await lookup(ctx,args);
      if(!bound) throw new BusinessError(summary.reason+"，"+summary.next);
      if(bound.revision!==args.expected_revision)throw new BusinessError("expected_revision 不符，请重新读取镜头参数");
      if(bound.fps!==args.fps)throw new BusinessError("fps 必须为 "+bound.fps);
      const [start,end]=args.span;
      const info=shotAdapters[bound.adapter];
      try {checkSpan({start,end},info.frames,info.fps);}
      catch {throw new BusinessError("span 必须在镜内 [0,"+info.frames+") 且最长 3 秒");}
      if(bound.adapter==="wind-title"&&[...bound.title!].length===1&&args.control==="overlap")
        throw new BusinessError("单字标题没有邻字惯性压缩，不能试调 overlap");
      const control=info.controls.find(c=>c.key===args.control&&c.object_id===args.object_id);
      if(!control)throw new BusinessError("object_id 与 control 没有对应关系");
      if(shotFiniteIntervals.has(bound.adapter)&&control.until!==undefined&&start>=control.until)throw new BusinessError("span 未包含参数生效区间，参数在镜内第 "+control.until+" 帧前结束");
      if(control.from!==undefined&&end<=control.from)throw new BusinessError("span 未包含参数生效区间，最早影响镜内第 "+control.from+" 帧");
      for(const id of args.preserve) {
        if(!info.objects.includes(id))throw new BusinessError("preserve 未登记对象 "+id);
        if(control.affects.includes(id))throw new BusinessError("preserve 与参数作用范围冲突 "+id);
      }
      if(new Set(args.variants).size!==args.variants.length||args.variants.includes(bound.values[control.key]!))
        throw new BusinessError("variants 不能重复或等于基准值");
      const trials=args.variants.map((value,i)=>{
        try{return checkedValues(info,{...bound.values,[control.key]:value});}
        catch {throw new BusinessError("variants["+i+"] 应在 "+control.min+"–"+control.max+"，步长 "+control.step);}
      });
      const global_span:[number,number]=[start+bound.first_frame,end+bound.first_frame];
      const effect_span:[number,number]=[control.from??0,shotFiniteIntervals.has(bound.adapter)?control.until??info.frames:info.frames];
      const unverified_spans:[number,number][]=[];
      if(start>effect_span[0])unverified_spans.push([effect_span[0],Math.min(start,effect_span[1])]);
      if(end<effect_span[1])unverified_spans.push([Math.max(end,effect_span[0]),effect_span[1]]);
      const budget={global_span,frames_per_trial:end-start,trial_count:trials.length,affects:control.affects,effect_span,unverified_spans};
      const runtime=args.target==="video"?shotRuntime(ctx.paths.root):undefined;
      if(runtime?.unknown.length)return {...budget,status:"unknown" as const,missing:runtime.missing,
        next:"无法核对 "+runtime.unknown.join("、")+"，请检查后重新规划"};
      if(runtime?.missing.length)return {...budget,status:"blocked" as const,missing:runtime.missing,next:"检查本机依赖和执行权限，再重新规划"};
      const preview={scene:bound.adapter,...(bound.title!==undefined&&{title:bound.title}),source_hash:bound.source_hash,start,end,base:bound.values,trials};
      const environment_hash=runtime?.environment_hash;
      const plan_hash=digest(JSON.stringify({args,preview,environment_hash}));
      return {...budget,status:"checked" as const,missing:[],preview,environment_hash,
        ...(args.target==="video"&&{execution:{shot_change:args,plan_hash}}),
        next:(args.target==="video"?"将 execution 保存为 JSON 后运行本机 live-preview.mjs，启动时复核计划":"在当前浏览器核对源码与 Canvas 2D 后试演")+(unverified_spans.length?"；采用会改变镜头参数而非仅截取试演窗口，正式交付须补看未验证影响区间":"")};
    }
  }),
};
