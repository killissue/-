import {expect,test} from "bun:test";
import * as THREE from "three";
import {faceChannels,facePresetLabels,facePreset,neutralFace,faceTrackSchema,sampleFace,setFaceKey,resolveFace,type FaceTrack} from "../shared/skeletal-motion/facial-expression";
import {createDemoStoryStage,storyStageSchema,evaluateStoryStage,applyStoryStageOperations} from "../shared/story-stage";
import {createStoryStageArt} from "../shared/story-stage-art";
import {createStoryFaceMorph} from "../client/src/story-stage/story-face-morph";
const neutral=neutralFace(),happy=facePreset("happy"),surprised=facePreset("surprised");
function track():FaceTrack{return faceTrackSchema.parse({base:neutral,keys:[{time:1,values:happy,ease:"linear"},{time:2,values:surprised,ease:"hold"}]});}
test("15 semantic channels, bounded presets, exact and history-independent expression keys",()=>{
 expect(faceChannels).toHaveLength(15);expect(Object.keys(facePresetLabels)).toHaveLength(9);
 for(const preset of Object.keys(facePresetLabels) as (keyof typeof facePresetLabels)[])for(const v of Object.values(facePreset(preset,.5)))expect(v>=0&&v<=.5).toBe(true);
 expect(sampleFace(track(),.5).smile).toBeCloseTo(happy.smile*.5);expect(sampleFace(track(),1.99)).toEqual(happy);
 expect(sampleFace(track(),2)).toEqual(surprised);const saved=sampleFace(track(),.71);sampleFace(track(),5);expect(sampleFace(track(),.71)).toEqual(saved);
 expect(resolveFace({...neutral,blinkLeft:1,eyeWide:1}).leftOpen).toBe(0);
 expect(resolveFace({...neutral,smile:1,frown:1,lookLeft:1,lookRight:1}).smile).toBe(0);
 expect(()=>faceTrackSchema.parse({base:{smile:1.5},keys:[]})).toThrow();
 expect(()=>setFaceKey(track(),{time:1,values:{...neutral,smile:7},ease:"linear"})).toThrow();
});
test("face track keeps all body, camera and physics state intact; bad edits are atomic",()=>{
 const stage=createDemoStoryStage();
 const before=evaluateStoryStage(stage,1);
 const next=applyStoryStageOperations(stage,[
  {kind:"update_object",id:"actor",changes:{face:track()}},
  {kind:"set_face_key",id:"actor",key:{time:3,values:facePreset("sad"),ease:"smooth"}},
 ]);
 expect(next.objects.find(o=>o.id==="actor")!.keys).toEqual(stage.objects.find(o=>o.id==="actor")!.keys);
 const after=evaluateStoryStage(next,1);
 expect(after.camera).toEqual(before.camera);expect(after.diagnostics).toEqual(before.diagnostics);
 const {face,faceBinding,...body}=after.objects.find(o=>o.id==="actor")!;
 expect(face).toEqual(happy);expect(body).toEqual(before.objects.find(o=>o.id==="actor")!);
 expect(()=>applyStoryStageOperations(next,[{kind:"set_face_key",id:"actor",key:{time:99,values:happy,ease:"linear"}}])).toThrow();
 expect(next.objects.find(o=>o.id==="actor")!.face?.keys).toHaveLength(3);
 expect(()=>applyStoryStageOperations(stage,[{kind:"update_object",id:"post",changes:{face:track()}}])).toThrow();
 expect(()=>applyStoryStageOperations(stage,[{kind:"remove_face_key",id:"actor",time:1}])).toThrow();
 expect(storyStageSchema.parse(stage)).toEqual(stage);
 const removed=applyStoryStageOperations(next,[{kind:"remove_face_key",id:"actor",time:3}]);expect(removed.objects.find(o=>o.id==="actor")!.face?.keys).toHaveLength(2);
});
test("native face uses actual head meshes, disabled actor remains visually legacy",()=>{
 const art=createStoryStageArt(new THREE.Scene(),"#444444"),o=evaluateStoryStage(createDemoStoryStage(),0).objects.find(o=>o.id==="actor")!;
 const node=art.build(o);const panel=node.object.getObjectByName("forma-expression")!;
 node.pose?.("idle",0);expect(panel.visible).toBe(false);
 node.pose?.("idle",0,neutral);expect(panel.visible).toBe(true);
 const snapshot=()=>panel.children.map(o=>[o.visible,o.position.toArray(),o.scale.toArray(),o.rotation.z]);
 const original=snapshot();node.pose?.("idle",0,happy);expect(snapshot()).not.toEqual(original);
 const smile=snapshot();node.pose?.("idle",0,surprised);expect(snapshot()).not.toEqual(smile);
 node.pose?.("idle",0,happy);expect(snapshot()).toEqual(smile);
 node.pose?.("idle",0,{...neutral,blinkRight:1});expect(panel.children[1]!.visible).toBe(false);
 node.pose?.("idle",0);expect(panel.visible).toBe(false);art.dispose();node.material?.dispose();
});
test("GLB explicit morph adapter validates before mutating, isolates instances, resets original weights",()=>{
 const geo=new THREE.BoxGeometry();const attr=geo.attributes.position!;
 const delta=attr.clone();delta.name="Smile";geo.morphAttributes.position=[delta];geo.morphTargetsRelative=true;
 const a=new THREE.Mesh(geo,new THREE.MeshStandardMaterial());const b=a.clone();a.morphTargetInfluences![0]=.15;b.morphTargetInfluences![0]=.3;
 const faceA=createStoryFaceMorph(a),faceB=createStoryFaceMorph(b),binding={model_sha256:"a".repeat(64),targets:{smile:"Smile"}};
 expect(faceA.names).toEqual(["Smile"]);faceA.apply(binding,happy);
 expect(a.morphTargetInfluences![0]).toBe(happy.smile);expect(b.morphTargetInfluences![0]).toBe(.3);
 faceB.apply(binding,neutral);expect(b.morphTargetInfluences![0]).toBe(0);
 expect(()=>faceA.apply({...binding,targets:{smile:"Missing"}},happy)).toThrow("找不到");
 expect(a.morphTargetInfluences![0]).toBe(.15);faceB.reset();expect(b.morphTargetInfluences![0]).toBe(.3);
});
