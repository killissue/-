import {expect,test} from "bun:test";
import * as T from "three";
import {resolve} from "node:path";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {ZipReader,Uint8ArrayReader,Uint8ArrayWriter} from "@zip.js/zip.js";
import {createAnchoredPose,createPublicSignFigure} from "../library/guides/design-assets/public-sign-figure/motion/index.mjs";
import {contactProbe} from "./fixtures/public-sign-contact.mjs";
import {createApplication} from "../runtime/application";
import {contextHub} from "../runtime/context-hub";
import {testDir} from "../scripts/lib/test-work.mjs";
const root=resolve(import.meta.dir,".."),library=resolve(root,"library");
const asset=resolve(library,"guides/design-assets/public-sign-figure");
const sides=["N","F"] as const;

test("same rig transfers planted contacts from hop to raised step and preserves the author-controlled body trajectory",()=>{
 const poseAt=createAnchoredPose(T),rest=poseAt(),actor=createPublicSignFigure(T);
 try{
  for(const kind of ["hop","step"]){
   let prev:ReturnType<typeof poseAt>|undefined,air=0,drift=0,legacyDrift=0;
   // Independent probe geometry, matching the preview and exact ellipsoid foot in figure.mjs.
   const platforms=kind==="hop"?[[-.69,.29,0],[.73,1.73,.10]]:[[-.70,.28,0],[.28,1.18,.12]];
   let prevLegacy:ReturnType<typeof poseAt>|undefined,prevOffset:T.Vector3|undefined;
   for(let i=0;i<=240;i++){
    const spec=contactProbe(T,poseAt,kind,i/120);
    const pose=poseAt(spec);
    // Equivalent prior manual inverse-group translation, same targets:
    // optional new path avoids duplicating this math in every project.
    const footTargets=Object.fromEntries(sides.map(k=>[k,{offset:spec.soleTargets[k].sole.clone().sub(rest.legs[k].sole).sub(spec.bodyOffset),planted:spec.soleTargets[k].planted}]));
    const manual=poseAt({crouch:spec.crouch,freeArmSwing:spec.freeArmSwing,footTargets});
    const rigid=poseAt({crouch:spec.crouch,freeArmSwing:spec.freeArmSwing});
    if(!pose.legs.N.planted&&!pose.legs.F.planted)air++;
    for(const k of sides){
     const leg=pose.legs[k];
     expect(leg.sole.distanceTo(spec.soleTargets[k].sole)).toBeLessThan(1e-10);
     if(leg.planted)expect(platforms.some(([a,b,y])=>leg.sole.z>=a!&&leg.sole.z<=b!&&Math.abs(leg.sole.y-y!)<1e-10)).toBe(true);
     // Foot has y radius .052, z radius .132, center offset +.025 z / +.052 y.
     // For the intersection with each flat ledge, check the lowest actual ellipse point.
     for(const [a,b,y] of platforms){
      const z=leg.sole.z+.025,dz=Math.max(a!-z,0,z-b!);
      if(dz>.132)continue;
      const clearance=leg.sole.y+.052-.052*Math.sqrt(1-(dz/.132)**2)-y!;
      expect(clearance).toBeGreaterThanOrEqual(-1e-10);
     }
     expect(leg.from.distanceTo(manual.legs[k].from.clone().add(spec.bodyOffset))).toBeLessThan(1e-10);
     expect(leg.joint.distanceTo(manual.legs[k].joint.clone().add(spec.bodyOffset))).toBeLessThan(1e-10);
     for(const chain of [leg,pose.arms[k]]){
      expect(chain.from.distanceTo(chain.joint)).toBeCloseTo(chain.lengths[0]!,10);
      expect(chain.joint.distanceTo(chain.end)).toBeCloseTo(chain.lengths[1]!,10);
     }
     if(leg.planted&&prev?.legs[k].planted){
      drift=Math.max(drift,leg.sole.distanceTo(prev.legs[k].sole));
      legacyDrift=Math.max(legacyDrift,rigid.legs[k].sole.clone().add(spec.bodyOffset).distanceTo(prevLegacy!.legs[k].sole.clone().add(prevOffset!)));
     }
    }
    prev=pose;prevLegacy=rigid;prevOffset=spec.bodyOffset;
   }
   expect(drift).toBeLessThan(1e-10);
   expect(legacyDrift).toBeGreaterThan(.001);
   expect(air>0).toBe(kind==="hop");
   const time=kind==="hop"?1.44:.95;
   const snap=()=>{actor.group.updateMatrixWorld(true);const a:number[]=[];actor.group.traverse((o:T.Object3D)=>a.push(...o.matrixWorld.elements));return a;};
   actor.apply(poseAt(contactProbe(T,poseAt,kind,time)));const original=snap();
   actor.apply(poseAt(contactProbe(T,poseAt,kind,.25)));actor.apply(poseAt(contactProbe(T,poseAt,kind,time)));
   expect(snap()).toEqual(original);actor.setStyle("lit");expect(snap()).toEqual(original);actor.setStyle("flat");
  }
  expect(()=>poseAt({bodyOffset:new T.Vector3(0,20,0)})).toThrow(/Unreachable/);
  expect(()=>poseAt({bodyOffset:new T.Vector3(NaN,0,0)})).toThrow(/finite/);
  expect(()=>poseAt({soleTargets:{N:{sole:new T.Vector3(0,0,100),planted:true}}})).toThrow(/Unreachable/);
  expect(()=>poseAt({footTargets:{},soleTargets:{}})).toThrow(/mutually exclusive/);
 }finally{actor.dispose()}
});

test("stage-specific character resource is discoverable but unrelated and negative scenes remain clean",async()=>{
 const app=await createApplication(root,testDir("public-sign-contact"),false);
 const call=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
 try{
  const p=await call("createProject",{goal:"三个不同镜头"});
  const scenes=new Map<string,number>();
  for(const [slug,intent] of [["hop","火柴人动画：跨过沟壑后落地"],["step","角色登阶，站稳"],["negative","不要火柴人动画，制作纯文字海报"],["other","电动剃须刀结构拆解"]]){const scene=await call("upsertScene",{project_id:p.id,slug,title:intent,intent,dur_frames:48});scenes.set(slug!,scene.id);}
  const run=await call("createRun",{project_id:p.id});
  for(const slug of ["hop","step"]){
   const result=await call("getRunFocus",{run_id:run.id,scene_id:slug});
   const guide=result.resource_stage_guidance?.find((x:any)=>x.resource_id==="public-sign-figure");
   expect(guide?.guidance).toContain("soleTargets");
   expect(guide?.resources).toContain("public-sign-figure");
   for(const stage of ["visual","review"] as const){
    const h=contextHub(app.raw,{project:p.id,scene:scenes.get(slug),stage,compact:true},library) as any;
    expect(h.brief.resource_stage_guidance?.find((x:any)=>x.resource_id==="public-sign-figure")?.stage).toBe(stage);
   }
  }
  for(const slug of ["negative","other"]){
   const result=await call("getRunFocus",{run_id:run.id,scene_id:slug});
   expect(result.resource_stage_guidance?.some((x:any)=>x.resource_id==="public-sign-figure")??false).toBe(false);
  }
  const h=contextHub(app.raw,{project:p.id,stage:"script",compact:true},library) as any;
  expect(h.brief.resource_stage_guidance).toBeUndefined();
 }finally{app.reader.raw.close();app.raw.close();}
});

test("current downloadable spatial source and original user source remain coherent",async()=>{
 const catalog=JSON.parse(readFileSync(resolve(library,"guides/design-assets/catalog.json"),"utf8"));
 const record=catalog.resources.find((r:any)=>r.id==="public-sign-figure");
 const bytes=readFileSync(resolve(asset,"spatial-source.zip"));
 expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.archiveSha256);
 const original=new ZipReader(new Uint8ArrayReader(readFileSync(resolve(asset,"source.zip"))),{useWebWorkers:false,checkCrc32:true});
 try{
  const first=(await original.getEntries()).find(e=>e.filename==="gong-gong-biao-zhi-xiao-ren-biao-zhun-shi-li.html");
  if(!first||first.directory||!first.getData)throw Error("original user source missing");
  expect(createHash("sha256").update(await first.getData(new Uint8ArrayWriter())).digest("hex")).toBe(record.sha256);
 }finally{await original.close()}
 const zip=new ZipReader(new Uint8ArrayReader(bytes),{useWebWorkers:false,checkCrc32:true});
 try{
  const files=await zip.getEntries();
  const canonical:Record<string,string>={"spatial/limb-ik.mjs":"shared/skeletal-motion/limb-ik.mjs","spatial/pose.mjs":"shared/skeletal-motion/public-sign-carry.mjs"};
  expect(readFileSync(resolve(asset,"motion/spatial/limb-ik.mjs"),"utf8")).toContain('from "../../../../../../shared/skeletal-motion/limb-ik.mjs"');
  expect(readFileSync(resolve(asset,"motion/spatial/pose.mjs"),"utf8")).toContain('from "../../../../../../shared/skeletal-motion/public-sign-carry.mjs"');
  for(const name of ["index.mjs","README.md","spatial/limb-ik.mjs","spatial/anchored-pose.mjs","spatial/figure.mjs","spatial/pose.mjs"]){
   const entry=files.find(e=>e.filename===name);
   if(!entry||entry.directory||!entry.getData)throw Error("missing "+name);
   expect(Buffer.from(await entry.getData(new Uint8ArrayWriter()))).toEqual(readFileSync(canonical[name]?resolve(root,canonical[name]!):resolve(asset,"motion",name)));
  }
 }finally{await zip.close()}
});
