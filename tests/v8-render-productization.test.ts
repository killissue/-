import {test,expect} from "bun:test";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createDemoStoryStage,createEmptyStoryStage,applyStoryStageOperations,storyStageSchema} from "../shared/story-stage";
import {adaptiveQuality,DEFAULT_RENDER_DIRECTION,effectiveQuality,renderPresets} from "../shared/render-direction";
import {createApplication} from "../runtime/application";
import {StoryStageExports} from "../server/src/story-stage-export";
import {publicStorySoundError,verifiedStorySoundPath} from "../server/src/actions/lib/story-sound";
import {testDir} from "../scripts/lib/test-work.mjs";
import {captureStoryStageFrames} from "../scripts/lib/creative-preview.mjs";

const root=resolve(import.meta.dir,"..");
const soundRef="/guides/design-assets/real-foley-evening/village-evening.mp3";
const soundPath=resolve(root,"library",soundRef.slice(1));
function pin(){const bytes=readFileSync(soundPath);return {ref:soundRef,sha256:createHash("sha256").update(bytes).digest("hex"),bytes:bytes.length}}
function leak(text:string){return /(?:\/agent\/|\/home\/|\/Users\/|[A-Za-z]:\\)/.test(text)}

test("旧场景默认不含 V6/V7 字段，局部改其他属性不污染原渲染路径",async()=>{
 const old=createDemoStoryStage();
 expect(old.spring).toBeUndefined();expect(old.render_direction).toBeUndefined();expect(old.environment_audio).toBeUndefined();
 expect(old.transfers).toBeUndefined();expect(old.field_tracks).toBeUndefined();
 const patched=applyStoryStageOperations(old,[{kind:"update_object",id:"actor",changes:{color:"#db8364"}},{kind:"update_scene",changes:{title:"只改标题"}}]);
 expect(patched.spring).toBeUndefined();expect(patched.render_direction).toBeUndefined();expect(patched.environment_audio).toBeUndefined();
 expect(patched.objects.find(o=>o.id==="post")).toEqual(old.objects.find(o=>o.id==="post"));
 expect(patched.camera).toEqual(old.camera);
 const app=await createApplication(root,testDir("v8-legacy-stage"),true);
 try{
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  const project=await call("createProject",{name:"旧影棚兼容",goal:"保持原渲染",script:""});
  const saved=await call("saveStoryStage",{project_id:project.id,expected_revision:0,stage:old});
  const next=await call("patchStoryStage",{project_id:project.id,expected_revision:saved.revision,operations:[{kind:"update_object",id:"marker",changes:{color:"#88aa77"}}]});
  expect(next.stage.spring).toBeUndefined();expect(next.stage.render_direction).toBeUndefined();expect(next.stage.environment_audio).toBeUndefined();
  expect(next.stage.transfers).toBeUndefined();expect(next.stage.field_tracks).toBeUndefined();
  const read=await call("getStoryStage",{project_id:project.id,director:true});
  expect(read.stage.render_direction).toBeUndefined();expect(read.guide.join(" ")).toContain("set_render_direction");
 }finally{app.reader.raw.close();app.raw.close()}
},20000);

test("getStoryStage.preview 拒绝过期修订，只读试算不写库",async()=>{
 const app=await createApplication(root,testDir("v8-preview-lock"),false);
 try{
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  const project=await call("createProject",{name:"预演锁",goal:"只读试算",script:""});
  const saved=await call("saveStoryStage",{project_id:project.id,expected_revision:0,stage:createDemoStoryStage()});
  const preview=await call("getStoryStage",{project_id:project.id,preview:{expected_revision:saved.revision,operations:[{kind:"set_render_direction",changes:{quality:"auto",...renderPresets["自然柔光"]}}]},sample_seconds:[0]});
  expect(preview.stage.render_direction).toBeUndefined();
  expect(preview.proposed_stage.render_direction.quality).toBe("auto");
  const after=await call("getStoryStage",{project_id:project.id});
  expect(after).toEqual({revision:saved.revision,stage:saved.stage});
  await expect(call("getStoryStage",{project_id:project.id,preview:{expected_revision:saved.revision-1,operations:[{kind:"update_scene",changes:{title:"过期"}}]}})).rejects.toThrow("修订");
  expect(await call("getStoryStage",{project_id:project.id})).toEqual(after);
 }finally{app.reader.raw.close();app.raw.close()}
},20000);

test("声音绑轨后删轨、缺文件和指纹失配给出明确失败且不泄露本机路径",async()=>{
 const empty=createEmptyStoryStage();
 const stage=applyStoryStageOperations({...empty,duration:4},[
  {kind:"update_field",changes:{mode:"横扫"}},{kind:"set_field_track",id:"nature",changes:{target:"溪谷"}},
  {kind:"set_environment_sound",id:"layer_a",changes:{asset:pin(),gain:.4,link:"track",track_id:"nature"}},
 ]);
 expect(()=>applyStoryStageOperations(stage,[{kind:"remove_field_track",id:"nature"}])).toThrow();
 expect(storyStageSchema.parse(stage).environment_audio?.[0]?.track_id).toBe("nature");
 const missing={ref:"/guides/design-assets/real-foley-evening/missing-layer.mp3",sha256:"a".repeat(64),bytes:12};
 expect(()=>verifiedStorySoundPath(resolve(root,"library"),missing)).toThrow("环境声原件缺失、改变或无效");
 try{verifiedStorySoundPath(resolve(root,"library"),{...pin(),sha256:"0".repeat(64)});}catch(error){
  const message=error instanceof Error?error.message:String(error);
  expect(message).toContain(soundRef);expect(leak(message)).toBe(false);
 }
 expect(leak(publicStorySoundError("无法读取 /agent/repos/forma/library/secret.wav"))).toBe(false);
 const app=await createApplication(root,testDir("v8-sound-guard"),false);
 try{
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  const project=await call("createProject",{name:"声音护栏",goal:"指纹",script:""});
  await expect(call("patchStoryStage",{project_id:project.id,expected_revision:0,operations:[{kind:"set_environment_sound",id:"x",changes:{asset:{...pin(),sha256:"0".repeat(64)}}}]})).rejects.toThrow();
  const failed=await call("getStoryStage",{project_id:project.id});
  expect(failed.revision).toBe(0);expect(failed.stage.environment_audio).toBeUndefined();
 }finally{app.reader.raw.close();app.raw.close()}
 const data=testDir("v8-sound-export-missing"),png=resolve(data,"x.png");
 const {execFile}=await import("node:child_process");const {promisify}=await import("node:util");
 await promisify(execFile)("ffmpeg",["-nostdin","-v","error","-n","-f","lavfi","-i","color=c=black:s=960x540:r=1","-frames:v","1",png]);
 const {readFile}=await import("node:fs/promises");
 const frame=await readFile(png);
 const broken={...createEmptyStoryStage(),duration:.51,environment_audio:[{id:"gone",asset:missing,gain:.3,link:"constant" as const,invert:false,offset:0}]};
 const capture:typeof captureStoryStageFrames=async(input,consume)=>{for(let i=0;i<input.frames;i++)await consume(frame,i)};
 const service=new StoryStageExports({data,library:resolve(root,"library"),base:"http://127.0.0.1:18735",readStage:async()=>({revision:1,stage:broken})},capture);
 try{
  const job=await service.handle({op:"start",project_id:1,expected_revision:1,fps:12});
  let result=job;for(let i=0;i<80&&result.state==="working";i++){await Bun.sleep(25);result=await service.handle({op:"status",id:job.id});}
  expect(result.state).toBe("failed");expect(result.error).toContain("环境声");expect(leak(result.error??"")).toBe(false);
 }finally{await service.close()}
},30000);

test("粒子、影响场和后期极端参数被 schema 与运行时双层封顶",()=>{
 const stage=createDemoStoryStage();
 expect(()=>applyStoryStageOperations(stage,[{kind:"set_render_direction",changes:{exposure:Number.NaN}}])).toThrow();
 expect(()=>applyStoryStageOperations(stage,[{kind:"set_render_direction",changes:{bloom:-1}}])).toThrow();
 expect(()=>applyStoryStageOperations(stage,[{kind:"set_render_direction",changes:{detail:9}}])).toThrow();
 expect(()=>applyStoryStageOperations(stage,[{kind:"update_field",changes:{width:99}}])).toThrow();
 expect(()=>applyStoryStageOperations(stage,[{kind:"update_field",changes:{noise:Number.NaN}}])).toThrow();
 expect(()=>applyStoryStageOperations(stage,[
  {kind:"add_object",object:{id:"glyph",name:"字",kind:"box",graphic:{kind:"text",text:"青"},color:"#ffffff",position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],keys:[]}},
  {kind:"set_transfer",id:"flow",changes:{from:"glyph",to:"post",start:0,end:1,count:99999}},
 ])).toThrow();
 expect(()=>applyStoryStageOperations(stage,[
  {kind:"add_object",object:{id:"glyph",name:"字",kind:"box",graphic:{kind:"star"},color:"#ffffff",position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],keys:[]}},
  {kind:"set_transfer",id:"flow",changes:{from:"glyph",to:"post",start:0,end:1,count:-8}},
 ])).toThrow();
 const auto=adaptiveQuality();
 for(let i=0;i<8;i++)auto.observe(60);expect(auto.level).toBe("draft");
 for(let i=0;i<40;i++)auto.observe(16);expect(auto.level).toBe("balanced");
 const direction={...DEFAULT_RENDER_DIRECTION,quality:"auto" as const};
 expect(effectiveQuality(direction,"draft",true)).toBe("final");
 expect(effectiveQuality(direction,"draft",false)).toBe("draft");
});

test("operateCreativeDraft 可发现并往返保存 V6/V7 局部操作",async()=>{
 const app=await createApplication(root,testDir("v8-operate-studio"),true);
 try{
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  const project=await call("createProject",{name:"影棚操作",goal:"组合能力",script:""});
  const read=await call("operateCreativeDraft",{project_id:project.id,target:"studio",intent:"read"});
  expect(read.state.director_guide.join(" ")).toContain("set_environment_sound");
  const applied=await call("operateCreativeDraft",{project_id:project.id,target:"studio",intent:"apply",edit:{kind:"patch_stage",expected_revision:0,operations:[
   {kind:"update_field",changes:{mode:"圆形",style:"晚霞"}},{kind:"set_render_direction",changes:{quality:"auto",mist:.2}},
  ]}});
  expect(applied.revision).toBe(1);
  const again=await call("operateCreativeDraft",{project_id:project.id,target:"studio",intent:"read"});
  expect(again.state.stage.spring.mode).toBe("圆形");expect(again.state.stage.render_direction.quality).toBe("auto");
  const caps=(await call("listCapabilities",{query:"空间影响场"})).capabilities;
  expect(caps.some((c:any)=>c.slug==="forma-spatial-stage")).toBe(true);
  expect((await call("listCapabilities",{query:"渲染方向"})).capabilities.some((c:any)=>c.slug==="forma-render-direction")).toBe(true);
  const match=await call("matchCapabilityNeeds",{needs:[{key:"look",subject:"影棚光影",effect:"spatial-material",dimension:"3d",mode:"authored",outcome:"可调曝光与薄雾",output:"png",inputs:["story-stage-scene"]}]});
  expect(match.results[0].candidates.some((c:any)=>c.slug==="forma-render-direction")).toBe(true);
 }finally{app.reader.raw.close();app.raw.close()}
},20000);
