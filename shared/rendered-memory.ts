import {Object3D,PerspectiveCamera,Vector3} from "three";
import {z} from "zod";
import type {StoryStage} from "./story-stage";
import {evaluateStoryStage,storyStageSchema,stagePose} from "./stage-sampling.mjs";

type Anchor={id:string;kind:"actor"|"object";position:[number,number];state?:string};

export function stageAnchors(stage:StoryStage,time:number,aspect:number){
  const frame=evaluateStoryStage(stage,time);
  const camera=new PerspectiveCamera(frame.camera.fov,aspect,.04,420);
  camera.position.fromArray(frame.camera.position);
  const target=new Vector3().fromArray(frame.camera.target);
  if(target.distanceToSquared(camera.position)<1e-8)target.copy(camera.position).add(new Vector3(0,0,-1));
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const entities:Anchor[]=[];
  for(const o of frame.objects){
    const root=new Object3D();
    root.position.fromArray(o.position);
    root.rotation.set(...o.rotation.map(a=>a*Math.PI/180) as [number,number,number]);
    root.scale.fromArray(o.scale);
    root.updateMatrixWorld();
    function add(id:string,local:number[],kind:Anchor["kind"],state?:string){
      const p=new Vector3().fromArray(local).applyMatrix4(root.matrixWorld).project(camera);
      if(!p.toArray().every(n=>Math.abs(n)<=1))return;
      entities.push({id,kind,position:[(1+p.x)/2,(1-p.y)/2],state});
    }
    if(o.kind==="actor"){
      const joints=stagePose(o.gesture,time).joints;
      add("actor:"+o.id,joints.hips,"actor",o.gesture);
      for(const [key,value] of Object.entries(joints)){
        if(key!=="hips")add("joint:"+o.id+":"+key,value as number[],"object");
      }
    }else add("object:"+o.id,[0,o.kind==="model"?0:.5,0],"object",o.kind);
  }
  return entities;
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
    for(let f=0;f<length;f++){
      const points="stage" in c?stageAnchors(c.stage,f/fps,c.aspect):c.sketch.frames[f]!;
      const entities=points.map(point=>{
        const prev=previous.get(point.id);
        if(!prev)return point;
        const [x,y]=point.position;
        return {...point,velocity:[x-prev.position[0],y-prev.position[1]]};
      });
      samples.push({frame:c.start+f,view:c.view,scene:c.scene,entities});
      previous=new Map(points.map(p=>[p.id,p]));
    }
  }
  return {run,fps,samples};
}
