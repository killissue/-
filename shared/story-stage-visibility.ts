import {PerspectiveCamera,Raycaster,Scene,Vector2,Vector3,type Object3D} from "three";
import {createStoryStageArt,type StoryStageArtNode} from "./story-stage-art.ts";
import {DEFAULT_STORY_STAGE_ENVIRONMENT,evaluateStoryStage,type StoryStage} from "./story-stage.ts";
import {stagePose} from "./skeletal-motion/actor-motion.mjs";

export type StoryVisibility="visible"|"occluded"|"out_of_frame"|"unknown";
export type VisibilityBasis="exact_mesh_ray"|"actor_mesh_samples"|"anchor_frustum"|"no_subject_surface"|"coincident_depth"|"unverified_model";
export type StoryAnchor={
 id:string;kind:"actor"|"object";position?:[number,number];state?:string;
 visibility?:StoryVisibility;visibility_basis?:VisibilityBasis;occluder?:string;
 depth_m?:number;occluder_depth_m?:number;
 mesh_samples?:Record<StoryVisibility,number>;
};
type Evidence=StoryAnchor&{visibility:StoryVisibility;visibility_basis:VisibilityBasis};
type Sample=ReturnType<typeof evaluateStoryStage>["objects"][number];
type Projection={position:[number,number];ndc:Vector2};

const clip=(point:Vector3,camera:PerspectiveCamera)=>{
 const z=point.clone().applyMatrix4(camera.matrixWorldInverse).z;
 return z<=-camera.near&&z>=-camera.far;
};
function project(point:Vector3,camera:PerspectiveCamera):Projection|null{
 if(!clip(point,camera))return null;
 const p=point.clone().project(camera);
 if(!p.toArray().every(n=>Number.isFinite(n)&&Math.abs(n)<=1))return null;
 return {position:[(1+p.x)/2,(1-p.y)/2],ndc:new Vector2(p.x,p.y)};
}
function sync(sample:Sample,node:StoryStageArtNode,at:number){
 node.object.position.fromArray(sample.position);
 node.object.rotation.set(...sample.rotation.map(a=>a*Math.PI/180) as [number,number,number]);
 node.object.scale.fromArray(sample.scale);
 node.pose?.(sample.gesture,at,sample.face);
}

/**
 * Both the visible shot and the CPU audit use createStoryStageArt. For a
 * primitive/joint ray, compare actual opaque triangle intersection distances,
 * not the physics collider, AABB, center depth or polygon-overlap heuristic.
 * A known blocker in front of a known subject is positive evidence even if
 * an external model is loaded elsewhere; otherwise unverified models make
 * a potential clear result unknown. Camera/frustum evidence remains explicit.
 *
 * Actor root is a summary of the exact sampled joint rays: any visible
 * surface sample means visible; all available subject-surface samples blocked
 * means occluded (not a claim about every silhouette pixel). Joint/primitive
 * positions are semantic projected anchors, not an image segmentation.
 */
export function createStoryVisibilityEvaluator(stage:StoryStage,aspect:number){
 if(!Number.isFinite(aspect)||aspect<=0)throw Error("无效影棚画幅");
 const scene=new Scene(),camera=new PerspectiveCamera(45,aspect,.04,420);
 const art=createStoryStageArt(scene,DEFAULT_STORY_STAGE_ENVIRONMENT.floor_color);
 const nodes=new Map<string,StoryStageArtNode>(),owners=new WeakMap<Object3D,string>();
 const targets:Object3D[]=[art.floor];
 owners.set(art.floor,"$floor");
 for(const sample of evaluateStoryStage(stage,0).objects){
  const node=art.build(sample);nodes.set(sample.id,node);scene.add(node.object);
  if(sample.kind!=="model")node.object.traverse(child=>{
   if((child as {isMesh?:boolean}).isMesh){targets.push(child);owners.set(child,sample.id);}
  });
 }
 const unknownModels=stage.objects.some(o=>o.kind==="model");
 const ray=new Raycaster();
 let disposed=false;

 function classify(id:string,kind:StoryAnchor["kind"],state:string|undefined,world:Vector3,owner:string):Evidence{
  const item={id,kind,state};
  const projected=project(world,camera);
  if(!projected)return {...item,visibility:"out_of_frame",visibility_basis:"anchor_frustum"};
  const position=projected.position;
  if(nodes.get(owner)?.kind==="model")return {...item,position,visibility:"unknown",visibility_basis:"unverified_model"};
  ray.setFromCamera(projected.ndc,camera);
  const hits=ray.intersectObjects(targets,false).filter(hit=>{let node:Object3D|null=hit.object;while(node){if(!node.visible)return false;node=node.parent;}return hit.distance>1e-8&&clip(hit.point,camera);});
  const subject=hits.find(hit=>owners.get(hit.object)===owner);
  if(!subject)return {...item,position,visibility:"unknown",visibility_basis:"no_subject_surface"};
  // Near-coplanar triangle hits are ambiguous at this precision; do not
  // invent a blocker from arbitrary ray-intersection traversal order.
  const blocker=hits.find(hit=>owners.get(hit.object)!==owner&&hit.distance<subject.distance-1e-5);
  if(blocker)return {...item,position,visibility:"occluded",visibility_basis:"exact_mesh_ray",
   occluder:owners.get(blocker.object),depth_m:subject.distance,occluder_depth_m:blocker.distance};
  if(unknownModels)return {...item,position,visibility:"unknown",visibility_basis:"unverified_model",depth_m:subject.distance};
  const tied=hits.some(hit=>owners.get(hit.object)!==owner&&Math.abs(hit.distance-subject.distance)<=1e-5);
  if(tied)return {...item,position,visibility:"unknown",visibility_basis:"coincident_depth",depth_m:subject.distance};
  return {...item,position,visibility:"visible",visibility_basis:"exact_mesh_ray",depth_m:subject.distance};
 }
 function sample(time:number):Evidence[]{
  if(disposed)throw Error("影棚遮挡求值器已释放");
  const at=Math.max(0,Math.min(stage.duration,Number.isFinite(time)?time:0));
  const frame=evaluateStoryStage(stage,at);
  camera.fov=frame.camera.fov;camera.updateProjectionMatrix();
  camera.position.fromArray(frame.camera.position);
  const target=new Vector3().fromArray(frame.camera.target);
  if(target.distanceToSquared(camera.position)<1e-8)target.copy(camera.position).add(new Vector3(0,0,-1));
  camera.lookAt(target);camera.updateMatrixWorld(true);
  for(const object of frame.objects)sync(object,nodes.get(object.id)!,at);
  scene.updateMatrixWorld(true);

  const entities:Evidence[]=[];
  for(const object of frame.objects){
   const root=nodes.get(object.id)!.object;
   const world=(local:number[])=>new Vector3().fromArray(local).applyMatrix4(root.matrixWorld);
   if(object.kind==="actor"){
    const joints=stagePose(object.gesture,at).joints;
    const hip=classify("actor:"+object.id,"actor",object.gesture,world(joints.hips),object.id);
    const jointEvidence=Object.entries(joints).filter(([key])=>key!=="hips").map(([key,value])=>
      classify("joint:"+object.id+":"+key,"object",undefined,world(value as number[]),object.id));
    const all=[hip,...jointEvidence],counts:Record<StoryVisibility,number>={visible:0,occluded:0,out_of_frame:0,unknown:0};
    for(const point of all)counts[point.visibility]++;
    const potential=all.some(point=>point.visibility==="unknown"&&point.visibility_basis!=="no_subject_surface");
    const blocker=all.find(point=>point.visibility==="occluded");
    const visibility:StoryVisibility=counts.visible>0?"visible":potential?"unknown":counts.occluded>0?"occluded":
      counts.out_of_frame===all.length?"out_of_frame":"unknown";
    // Keep the old projected hip as the continuity anchor; if hips are off
    // frame but a joint remains visible, record visibility without inventing
    // a substitute position that could cause a false motion jump.
    entities.push({id:hip.id,kind:"actor",state:hip.state,...(hip.position?{position:hip.position}:{}),
     visibility,visibility_basis:"actor_mesh_samples",mesh_samples:counts,
     ...(visibility==="occluded"&&blocker?.occluder?{occluder:blocker.occluder}:{})});
    entities.push(...jointEvidence);
   }else entities.push(classify("object:"+object.id,"object",object.kind,world([0,object.kind==="model"?0:.5,0]),object.id));
  }
  return entities;
 }
 return {sample,dispose(){
  if(disposed)return;disposed=true;
  for(const node of nodes.values()){node.dispose?.();node.material?.dispose();}
  art.dispose();
 }};
}

/** Explicit evidence includes out-of-frame anchors. The old projected-only
 * stageAnchors entry remains a filtered compatibility view. */
export function stageVisibilityEvidence(stage:StoryStage,time:number,aspect:number){
 const evaluator=createStoryVisibilityEvaluator(stage,aspect);
 try{return evaluator.sample(time);}finally{evaluator.dispose();}
}
