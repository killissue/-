import {test,expect} from "bun:test";
import * as T from "three";
import {createStoryStageArt} from "../shared/story-stage-art";
import {storybookPersonas,storybookPersonaIds} from "../shared/storybook-persona";
import {createDemoStoryStage,applyStoryStageOperations,evaluateStoryStage,storyStageSchema} from "../shared/story-stage";
import {createStorybookGarment,storybookHair,storybookCoat} from "../shared/storybook-garment";
import {facePreset} from "../shared/skeletal-motion/facial-expression";
test("four visual personas share one stage pose and remain explicit opt-in",()=>{
 const original=createDemoStoryStage(),stage=original; const old=evaluateStoryStage(original,1.5);
 const art=createStoryStageArt(new T.Scene(),"#d9d3c4");
 for(const id of storybookPersonaIds){
  const p=storybookPersonas[id],changed=applyStoryStageOperations(stage,[{kind:"update_object",id:"actor",changes:{actor_look:{kind:"line-art",ink:"#4d3b34",stroke:.0052,surface:"storybook",character:"human",persona:id}}}]);
  const actual=evaluateStoryStage(changed,1.5),{actorLook,...actor}=actual.objects.find(o=>o.id==="actor")!;
  expect(actor).toEqual(old.objects.find(o=>o.id==="actor")!);expect(actual.diagnostics).toEqual(old.diagnostics);
  const obj=art.build(actual.objects.find(o=>o.id==="actor")!);const head=obj.object.getObjectByName("forma-actor-head")!;
  expect(head.scale.toArray()).toEqual([...p.head]);expect(obj.object.getObjectByName("forma-persona-hair")).toBeDefined();
  expect(obj.object.getObjectByName("forma-line-expression")).toBeDefined();
  const cloth:T.Group[]=[];obj.object.traverse(o=>{if(o.name==="forma-storybook-continuous-garment")cloth.push(o as T.Group);});
  expect(cloth).toHaveLength(4);
  const sample=()=>cloth.map(g=>Array.from((g.children[0] as T.Mesh).geometry.getAttribute("position").array));
  obj.pose!("wave",2.1,facePreset("happy",.8));const a=sample();
  obj.pose!("walk",.4,facePreset("focused",.7));expect(sample()).not.toEqual(a);
  obj.pose!("wave",2.1,facePreset("happy",.8));expect(sample()).toEqual(a);
  expect(a.every(v=>v.every(Number.isFinite))).toBe(true);obj.dispose?.();obj.material?.dispose();
 }
 art.dispose();
 expect(storyStageSchema.safeParse({...original,objects:original.objects.map(o=>o.id==="actor"?{...o,actor_look:{kind:"line-art",ink:"#4d3b34",stroke:.004,surface:"cel",persona:"moss"}}:o)}).success).toBe(false);
 expect(storyStageSchema.safeParse({...original,objects:original.objects.map(o=>o.id==="actor"?{...o,actor_look:{kind:"line-art",ink:"#4d3b34",stroke:.004,surface:"storybook",character:"cat",persona:"moss"}}:o)}).success).toBe(false);
});
test("cloth bends continuously and preserves indexed mesh, no extra skeleton",()=>{
 const mat=new T.MeshBasicMaterial(),shell=new T.MeshBasicMaterial({side:T.BackSide}),g=createStorybookGarment(mat,shell,.08,.004);
 const a=new T.Vector3(0,1,0),b=new T.Vector3(0,.55,.15),c=new T.Vector3(0,.1,0);
 g.update(a,b,c);const mesh=g.group.children[0] as T.Mesh,index=mesh.geometry.getIndex()!,attr=mesh.geometry.getAttribute("position"),before=Array.from(attr.array);
 g.update(a,b.clone().add(new T.Vector3(.1,0,0)),c);expect(mesh.geometry.getIndex()).toBe(index);expect(mesh.geometry.getAttribute("position")).toBe(attr);expect(Array.from(attr.array)).not.toEqual(before);
 g.update(a,b,c);expect(Array.from(attr.array)).toEqual(before);
 g.dispose();mat.dispose();shell.dispose();
 for(const style of ["part","cap","elder","bob"] as const){const hair=storybookHair(style);expect(hair.index!.count).toBeGreaterThan(100);expect(Array.from(hair.getAttribute("position").array).every(Number.isFinite)).toBe(true);hair.dispose();}
 for(const p of Object.values(storybookPersonas)){const coat=storybookCoat(p.torso[0],p.accessory);expect(coat.index!.count).toBeGreaterThan(100);coat.dispose();}
});

test("moss short scarf has two neck wraps and two cloth ends attached to the actor torso only",()=>{
 const base=createDemoStoryStage(),art=createStoryStageArt(new T.Scene(),"#d9d3c4");
 for(const id of storybookPersonaIds){
  const stage=applyStoryStageOperations(base,[{kind:"update_object",id:"actor",changes:{actor_look:{kind:"line-art",ink:"#4d3b34",stroke:.0052,surface:"storybook",character:"human",persona:id}}}]);
  const obj=art.build(evaluateStoryStage(stage,1.5).objects.find(o=>o.id==="actor")!);
  const scarf=obj.object.getObjectByName("forma-moss-short-scarf");
  if(id!=="moss"){expect(scarf).toBeUndefined();}else{
   expect(scarf).toBeDefined();expect(scarf!.children.filter(o=>o.name==="scarf-wrap")).toHaveLength(2);
   for(const name of ["scarf-short-end","scarf-long-end"]){
    const end=scarf!.getObjectByName(name) as T.Mesh;expect(end).toBeDefined();
    expect(end.geometry.index!.count).toBeGreaterThan(100);
    expect(Array.from(end.geometry.getAttribute("position").array).every(Number.isFinite)).toBe(true);
   }
   obj.pose!("wave",2.1,facePreset("happy",.8));obj.object.updateMatrixWorld(true);const before=scarf!.matrixWorld.toArray();
   obj.pose!("walk",.4,facePreset("happy",.8));obj.object.updateMatrixWorld(true);expect(scarf!.matrixWorld.toArray()).not.toEqual(before);
   obj.pose!("wave",2.1,facePreset("happy",.8));obj.object.updateMatrixWorld(true);expect(scarf!.matrixWorld.toArray()).toEqual(before);
  }
  obj.dispose?.();obj.material?.dispose();
 }art.dispose();
});
