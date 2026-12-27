import {test,expect} from "bun:test";
import * as T from "three";
import {createCelMaterialBank,celRoles} from "../shared/story-cel-material";
import {createStoryStageArt} from "../shared/story-stage-art";
import {createDemoStoryStage,storyStageSchema,evaluateStoryStage,applyStoryStageOperations} from "../shared/story-stage";
test("four-band toon ramp and deterministic real UV role textures",()=>{
 const bank=createCelMaterialBank(),wood=bank.material("#d6a67a","wood"),water=bank.material("#82bfcd","water"),fabric=bank.material("#78b9b0","fabric"),fur=bank.material("#ffffff","fur");
 expect(wood.isMeshToonMaterial).toBe(true);expect(wood.gradientMap).toBe(water.gradientMap);
 expect(Array.from((wood.gradientMap as T.DataTexture).image.data as Uint8Array)).toEqual([92,165,225,255]);
 expect(wood.map).not.toBe(water.map);expect(wood.map).toBe(bank.material("#000000","wood").map);
 expect((wood.map as T.DataTexture).image.data).not.toEqual((water.map as T.DataTexture).image.data);
 expect(((fur.map as T.DataTexture).image.data as Uint8Array).some((v:number,i:number)=>i%4===0&&v<220)).toBe(true);
 expect(celRoles).toContain("fabric");wood.dispose();water.dispose();fabric.dispose();fur.dispose();bank.dispose();
});
test("cat is a visual option on the original actor rig; old scene is preserved",()=>{
 const stage=createDemoStoryStage(),old=evaluateStoryStage(stage,1),change=applyStoryStageOperations(stage,[
 {kind:"update_object",id:"actor",changes:{actor_look:{kind:"line-art",ink:"#34474a",stroke:.0045,character:"cat",surface:"cel"}}},
 {kind:"update_object",id:"post",changes:{surface_profile:{kind:"cel",role:"wood"}}}
 ]);
 const next=evaluateStoryStage(change,1);expect(old.camera).toEqual(next.camera);expect(old.diagnostics).toEqual(next.diagnostics);
 const {actorLook,...body}=next.objects.find(o=>o.id==="actor")!;expect(body).toEqual(old.objects.find(o=>o.id==="actor")!);
 expect(actorLook?.character).toBe("cat");const art=createStoryStageArt(new T.Scene(),"#e8d9be"),node=art.build(next.objects.find(o=>o.id==="actor")!);
 node.pose?.("walk",1);expect(node.object.getObjectByName("forma-cat-tail")).toBeDefined();expect(node.object.getObjectByName("forma-line-expression")).toBeDefined();
 expect(node.material instanceof T.MeshToonMaterial).toBe(true);node.dispose?.();node.material?.dispose();art.dispose();
 expect(()=>applyStoryStageOperations(stage,[{kind:"update_object",id:"actor",changes:{surface_profile:{kind:"cel",role:"wood"}}}])).toThrow();
});
test("native +Y GLB span follows solved object anchors at fractional frames without changing physical contact",()=>{
 const source=createDemoStoryStage(),pin={resource_id:"line",ref:"/guides/design-assets/line/unit.glb",sha256:"a".repeat(64),bytes:128};
 const line={id:"link",name:"线段",kind:"model" as const,color:"#000000",position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],keys:[],model:pin,span:{from_id:"actor",to_id:"marker",from_anchor:[0,1.1,.2],to_anchor:[0,.5,0]}};
 const stage=storyStageSchema.parse({...source,objects:[...source.objects,line]});
 for(const t of [0,.1,1.12,2.63,4.9,6.49]){const s=evaluateStoryStage(stage,t),l=s.objects.find(o=>o.id==="link")!,target=s.objects.find(o=>o.id==="marker")!;
 const v=new T.Vector3(0,l.scale[1],0).applyEuler(new T.Euler(...l.rotation.map(x=>x*Math.PI/180) as [number,number,number])).add(new T.Vector3(...l.position));
 const expected=new T.Vector3(0,.5,0).multiply(new T.Vector3(...target.scale)).applyEuler(new T.Euler(...target.rotation.map(x=>x*Math.PI/180) as [number,number,number])).add(new T.Vector3(...target.position));expect(v.distanceTo(expected)).toBeLessThan(1e-9);}
 expect(storyStageSchema.safeParse({...stage,objects:stage.objects.map(o=>o.id==="link"?{...o,span:{...o.span,from_id:"link"}}:o)}).success).toBe(false);
});

test("storybook uses deterministic pigment on real UVs and preserves native pose",()=>{
 const a=createCelMaterialBank(),b=createCelMaterialBank();
 const one=a.storybookMaterial("#bf6653","fabric"),two=b.storybookMaterial("#bf6653","fabric"),wood=a.storybookMaterial("#bf6653","wood");
 expect(one.isMeshBasicMaterial).toBe(true);expect(one.toneMapped).toBe(false);
 expect(one.map).toBe(a.storybookMaterial("#ffffff","fabric").map);
 const data=(m:T.MeshBasicMaterial)=>(m.map as T.DataTexture).image.data;
 expect(data(one)).toEqual(data(two));expect(data(one)).not.toEqual(data(wood));
 const stage=createDemoStoryStage(),authored=applyStoryStageOperations(stage,[
 {kind:"update_object",id:"actor",changes:{actor_look:{kind:"line-art",ink:"#533c34",stroke:.0062,surface:"storybook",character:"cat"}}},
 {kind:"update_object",id:"post",changes:{surface_profile:{kind:"storybook",role:"wood"}}}
 ]);
 const old=evaluateStoryStage(stage,1),next=evaluateStoryStage(authored,1);
 expect(next.camera).toEqual(old.camera);expect(next.diagnostics).toEqual(old.diagnostics);
 const {actorLook,...sample}=next.objects.find(o=>o.id==="actor")!;expect(sample).toEqual(old.objects.find(o=>o.id==="actor")!);
 const art=createStoryStageArt(new T.Scene(),"#d6d4a3"),node=art.build(next.objects.find(o=>o.id==="actor")!);
 expect(node.material).toBeInstanceOf(T.MeshBasicMaterial);expect(node.object.getObjectByName("forma-actor-head")!.scale.x).toBe(1.55);
 expect(node.object.getObjectByName("forma-line-expression")).toBeDefined();
 node.pose?.("reach",2);node.object.updateMatrixWorld(true);
 const first=node.object.getObjectByName("forma-actor-head")!.matrixWorld.toArray();node.pose?.("idle",.1);node.pose?.("reach",2);node.object.updateMatrixWorld(true);
 expect(node.object.getObjectByName("forma-actor-head")!.matrixWorld.toArray()).toEqual(first);
 node.dispose?.();node.material?.dispose();art.dispose();one.dispose();two.dispose();wood.dispose();a.dispose();b.dispose();
});
