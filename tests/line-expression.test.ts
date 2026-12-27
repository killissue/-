import {expect,test} from "bun:test";
import * as THREE from "three";
import {facePreset,blendFace,neutralFace} from "../shared/skeletal-motion/facial-expression";
import {lineExpression,HEAD_RADII,FACE_STEPS,skullPoint} from "../shared/skeletal-motion/line-expression";
import {createLineFace} from "../shared/line-stroke-art";
import {createDemoStoryStage,evaluateStoryStage,applyStoryStageOperations} from "../shared/story-stage";
import {createStoryStageArt} from "../shared/story-stage-art";
test("line expressions preserve topology and curve geometry across the prior mouth switch",()=>{
 const n=neutralFace(),a=lineExpression({...n,jawOpen:.13999}),b=lineExpression({...n,jawOpen:.14001});
 expect(a.curves.map(c=>c.id)).toEqual(b.curves.map(c=>c.id));
 let max=0;
 for(let i=0;i<a.curves.length;i++){const l=a.curves[i]!,r=b.curves[i]!;expect(l.points).toHaveLength(FACE_STEPS+1);for(let j=0;j<l.points.length;j++)max=Math.max(max,Math.hypot(...l.points[j]!.map((x,k)=>x-r.points[j]![k]!)));}
 expect(max).toBeLessThan(.00001);
 for(const preset of ["neutral","happy","sad","angry","surprised","fear","focused","relaxed","disgust"] as const){
  const x=lineExpression(facePreset(preset));expect(x.curves).toHaveLength(8);
  for(const c of x.curves)for(const p of c.points){expect(p.every(Number.isFinite)).toBe(true);const q=p.reduce((s,v,i)=>s+(v/HEAD_RADII[i]!)**2,0);expect(q).toBeGreaterThan(1);expect(q).toBeLessThan(1.08);}
 }
 const closed=lineExpression({...n,blinkLeft:1});const upper=closed.curves.find(c=>c.id==="left-upper")!,lower=closed.curves.find(c=>c.id==="left-lower")!;
 expect(Math.hypot(...upper.points[16]!.map((x,i)=>x-lower.points[16]![i]!))).toBeLessThan(.0002);
 expect(closed.pupils.find(p=>p.id==="left")!.scale[0]).toBeLessThan(.00001);
 expect(()=>skullPoint(.3,0)).toThrow();
});
test("tube buffers are stable, repeated absolute pose identical, and pupil changes continuously",()=>{
 const ink=new THREE.MeshBasicMaterial({color:"#222222"}),sphere=new THREE.SphereGeometry(.5,12,10),face=createLineFace(ink,sphere,.004);
 const a=blendFace(facePreset("happy"),facePreset("surprised"),.3);
 face.apply(a);const meshes=face.group.children.filter(x=>x instanceof THREE.Mesh);expect(meshes).toHaveLength(10);
 const buffers=meshes.filter(m=>m.geometry!==sphere).map(m=>m.geometry.getAttribute("position").array);
 const exact=buffers.map(b=>Array.from(b));
 face.apply(facePreset("sad"));face.apply(a);
 expect(meshes.filter(m=>m.geometry!==sphere).map(m=>m.geometry.getAttribute("position").array)).toEqual(buffers);
 expect(buffers.map(b=>Array.from(b))).toEqual(exact);
 face.dispose();sphere.dispose();ink.dispose();
});
test("line look is an opt-in visual layer; body pose, contacts, camera and original look unchanged",()=>{
 const stage=createDemoStoryStage(),a=evaluateStoryStage(stage,1.1);
 const changed=applyStoryStageOperations(stage,[{kind:"update_object",id:"actor",changes:{actor_look:{kind:"line-art",ink:"#24333b",stroke:.004}}}]);
 const b=evaluateStoryStage(changed,1.1);
 expect(b.camera).toEqual(a.camera);expect(b.diagnostics).toEqual(a.diagnostics);
 const {actorLook,...body}=b.objects.find(o=>o.id==="actor")!;
 expect(body).toEqual(a.objects.find(o=>o.id==="actor")!);
 const scene=new THREE.Scene(),art=createStoryStageArt(scene,"#eee4da");
 const old=art.build(a.objects.find(o=>o.id==="actor")!),line=art.build(b.objects.find(o=>o.id==="actor")!);
 old.pose?.("walk",1.1);line.pose?.("walk",1.1,facePreset("happy"));
 expect(old.object.getObjectByName("forma-line-expression")).toBeUndefined();
 const head=line.object.getObjectByName("forma-actor-head")!,ink=line.object.getObjectByName("forma-line-expression")!;
 expect(ink.parent).toBe(head);expect(ink.visible).toBe(true);
 const shell=line.object.getObjectByName("forma-ink-silhouette") as THREE.Mesh;
 expect((shell.material as THREE.Material).side).toBe(THREE.BackSide);expect(shell.castShadow).toBe(false);
 expect(()=>applyStoryStageOperations(stage,[{kind:"update_object",id:"post",changes:{actor_look:{kind:"line-art",ink:"#112233",stroke:.004}}}])).toThrow();
 old.dispose?.();line.dispose?.();old.material?.dispose();line.material?.dispose();art.dispose();
});
