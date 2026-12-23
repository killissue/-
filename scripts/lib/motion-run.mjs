import {z} from "zod";
import {directorCall} from "./director-api.mjs";
import manifest from "../capabilities/forma-choreography.json" with {type:"json"};

const frozen=z.object({
  fps:z.number().int().min(1).max(120),
  plan:z.object({
    dur:z.number().int().positive().max(14400),
    motion_baseline:z.object({
      mode:z.enum(["press-play","light"]),provider:z.literal(manifest.slug),version:z.literal(manifest.version),
      bpm:z.number().min(10).max(400),origin:z.number().finite(),shutterSeconds:z.number().nonnegative(),
      samples:z.number().int().min(1).max(32),previewSamples:z.number().int().min(1).max(32),
    }).optional()
  })
});

// No lookup of today's preferences for historical runs. Standalone jobs
// continue to use the scene's original defaults and do not need a server.
export async function resolveMotionJob(input,call=directorCall){
  const {run_id,scene_id,quality,...params}=input;
  if(run_id===undefined && scene_id===undefined){
    if(quality!==undefined)throw Error("按档位采样须指定执行单和场景，独立渲染请使用 samples");
    return {spec:params};
  }
  if(run_id===undefined||!scene_id)throw Error("请同时指定 run_id 和 scene_id");
  const response=await call("getRunBrief",{run_id,scene_id},process.env.DIRECTOR_URL);
  const result=frozen.safeParse(response.scene);
  if(!result.success)throw Error("场景缺少有效的帧率和时长，或旧动效版本不匹配。请核对执行单与场景。");
  const {fps,plan:{dur,motion_baseline:base}}=result.data;
  if(params.fps!==undefined && params.fps!==fps)throw Error("帧率与冻结项目不符");
  if(params.beats!==undefined)throw Error("执行单按冻结场景帧数渲染，请用 range 选取局部");
  // A guide is creative context only. Keep timing, never derive settings
  // from attached guides. Only the old defaults preview froze a baseline.
  if(!base){
    if(quality!==undefined)throw Error("新执行单只提供场景时长和帧率，请用 samples 指定采样次数");
    return {spec:{fps,frames:dur,...params},receipt:{run_id,scene_id}};
  }
  const preview=quality==="preview"||(!quality&&Boolean(params.range));
  const spec={fps,frames:dur,origin:base.origin,bpm:base.bpm,shutterSeconds:base.shutterSeconds,
    samples:preview?base.previewSamples:base.samples,...params};
  return {spec,receipt:{run_id,scene_id,quality:preview?"preview":"final",baseline:base}};
}
