import {z} from "zod";
import type {StoryStage} from "./story-stage";
import {storyStageSchema} from "./stage-sampling.mjs";
import {createStoryVisibilityEvaluator,stageVisibilityEvidence,type StoryAnchor} from "./story-stage-visibility.ts";

type Anchor=StoryAnchor;
// Preserve the legacy projected-point list (no off-frame points); add actual
// depth status for in-frame observations. Full visual memory uses the explicit
// evidence sampler instead, so out-of-frame is distinguished from missing.
export function stageAnchors(stage:StoryStage,time:number,aspect:number){
  return stageVisibilityEvidence(stage,time,aspect).filter((point):point is typeof point & {position:[number,number]}=>point.position!==undefined);
}

const common={scene:z.string().trim().min(1),view:z.string().trim().min(1),start:z.number().int().nonnegative()};
const clip=z.union([
  z.object({...common,stage:storyStageSchema,aspect:z.number().positive(),frames:z.number().int().positive()}).strict(),
  z.object({...common,sketch:z.object({run:z.number().int().positive(),fps:z.number().positive(),
    frames:z.array(z.array(z.object({id:z.string(),kind:z.enum(["actor","object"]),position:z.tuple([z.number(),z.number()]),state:z.string().optional()}))).min(1)
  }).strict()}).strict()
]);
const recipe=z.object({run:z.number().int().positive(),fps:z.number().int().positive().max(240),clips:z.array(clip).min(1)}).strict();

export function renderedMemory(raw:unknown){
  const {run,fps,clips}=recipe.parse(raw);
  const samples:{scene:string;view:string;frame:number;entities:(Anchor & {velocity?:number[]})[]}[]=[];
  for(const c of clips){
    if("sketch" in c&&(c.sketch.run!==run||c.sketch.fps!==fps))throw Error("草图轨迹执行单或帧率不符");
    const length="stage" in c?c.frames:c.sketch.frames.length;
    if("stage" in c&&length>Math.ceil(c.stage.duration*fps))throw Error("超出影棚时间轴");
    const last=samples.at(-1);
    if(last&&c.start<=last.frame)throw Error("轨迹区间重叠或顺序错误");
    let previous=new Map<string,Anchor>();
    const evaluator="stage" in c?createStoryVisibilityEvaluator(c.stage,c.aspect):null;
    try{
      for(let f=0;f<length;f++){
        const points:Anchor[]=evaluator?evaluator.sample(f/fps):("sketch" in c?c.sketch.frames[f]!:[]);
        const entities=points.map(point=>{
          const prev=previous.get(point.id);
          // A hidden/unknown/out-of-frame anchor has a latent projection, not
          // an observed screen trajectory. Never infer velocity across it.
          const observed=(p:Anchor)=>p.visibility===undefined||p.visibility==="visible";
          if(!prev?.position||!point.position||!observed(prev)||!observed(point))return point;
          const [x,y]=point.position;
          return {...point,velocity:[x-prev.position[0],y-prev.position[1]]};
        });
        samples.push({frame:c.start+f,view:c.view,scene:c.scene,entities});
        previous=new Map(points.map(p=>[p.id,p]));
      }
    }finally{evaluator?.dispose();}
  }
  return {run,fps,samples};
}
