import {test,expect} from "bun:test";
import {readFile} from "node:fs/promises";
import * as T from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {glyphMesh} from "../client/src/story-stage/graphic";
import {transferLayer} from "../client/src/story-stage/transfer-layer";
import {createDemoStoryStage,applyStoryStageOperations,transferDefaults} from "../shared/story-stage";
test("AI 图文局部替换保留原有关键帧，非法载体与空白文本拒绝",()=>{
 const stage=createDemoStoryStage();
 const a=applyStoryStageOperations(stage,[{kind:"update_object",id:"post",changes:{graphic:{kind:"text",text:"飞鸟"}}}]);
 const b=applyStoryStageOperations(a,[{kind:"update_object",id:"post",changes:{graphic:{kind:"diamond"}}}]);
 expect(b.objects[0]?.graphic?.kind).toBe("diamond");expect(b.camera).toEqual(stage.camera);
 expect(()=>applyStoryStageOperations(a,[{kind:"update_object",id:"actor",changes:{graphic:{kind:"ring"}}}])).toThrow();
 expect(()=>applyStoryStageOperations(a,[{kind:"update_object",id:"post",changes:{graphic:{kind:"text",text:"  "}}}])).toThrow();
});
test("圆环中心是真实空洞",()=>{
 const mesh=new T.Mesh(glyphMesh({kind:"ring"}));
 const ray=new T.Raycaster(new T.Vector3(0,.5,1),new T.Vector3(0,0,-1));
 expect(ray.intersectObject(mesh)).toHaveLength(0);
 ray.ray.origin.x=.42;expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
});
test("蒙皮原件的骨骼位移传播至粒子，回到原姿势后位置一致",async()=>{
 const raw=await readFile(new URL("../integrations/humanoid-rig/models/kuangya-miner.vrm",import.meta.url));
 const glb=await new GLTFLoader().parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength) as ArrayBuffer,"");
 const model=glb.scene,scene=new T.Scene(),src=new T.Mesh(glyphMesh({kind:"star"}));
 const skins:T.SkinnedMesh[]=[];model.traverse(o=>{if(o instanceof T.SkinnedMesh)skins.push(o)});
 expect(skins.length).toBeGreaterThan(0);
 const fx=transferLayer(scene,new Map<string,{object:T.Object3D}>([["src",{object:src}],["model",{object:model}]]));
 fx.update([{...transferDefaults,from:"src",to:"model",id:"flow",start:0,end:1}],.89);
 function sample(){
  const undo:Array<()=>void>=[];fx.paint(undo);
  const pos=Array.from((scene.children[0] as T.Points).geometry.getAttribute("position").array);
  undo.reverse().forEach(f=>f());return pos;
 }
 const original=sample();expect(original.every(Number.isFinite)).toBe(true);
 const bones=skins[0]!.skeleton.bones,root=bones.find(b=>!bones.includes(b.parent as T.Bone))!;
 const initial=root.position.clone();root.position.x+=.38;
 const changed=sample();expect(changed.some((x,i)=>Math.abs(x-original[i]!)>.01)).toBe(true);
 root.position.copy(initial);expect(sample()).toEqual(original);fx.dispose();
});
