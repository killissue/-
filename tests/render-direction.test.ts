import {test,expect} from "bun:test";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {Scene} from "three";
import {createDemoStoryStage,createEmptyStoryStage,applyStoryStageOperations,storyStageSchema,springDefault} from "../shared/story-stage";
import {adaptiveQuality,DEFAULT_RENDER_DIRECTION,effectiveQuality,environmentSoundSamples,qualityBudget,renderPresets} from "../shared/render-direction";
import {spring} from "../client/src/story-stage/spring";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
const root=resolve(import.meta.dir,".."),ref="/guides/design-assets/real-foley-evening/village-evening.mp3";
const path=resolve(root,"library",ref.slice(1));
function pin(){const b=readFileSync(path);return {ref,sha256:createHash("sha256").update(b).digest("hex"),bytes:b.length}}
test("V7 look is opt-in, partial and reversible; old authored geometry and camera are untouched",()=>{
 const old=createDemoStoryStage();
 expect(storyStageSchema.parse(old).render_direction).toBeUndefined();
 const next=applyStoryStageOperations(old,[{kind:"set_render_direction",changes:{quality:"auto",...renderPresets["自然柔光"]}},{kind:"set_render_direction",changes:{mist:.65}}]);
 expect(next.objects).toEqual(old.objects);expect(next.camera).toEqual(old.camera);expect(next.render_direction?.quality).toBe("auto");
 expect(next.render_direction?.mist).toBe(.65);expect(next.render_direction?.bloom).toBe(.15);
 expect(storyStageSchema.parse(JSON.parse(JSON.stringify(next)))).toEqual(next);
 expect(applyStoryStageOperations(next,[{kind:"clear_render_direction"}])).toEqual(old);
 expect(()=>applyStoryStageOperations(old,[{kind:"set_render_direction",changes:{exposure:999}}])).toThrow();
});
test("quality automatic hysteresis and final export do not mutate saved parameters",()=>{
 const auto=adaptiveQuality();for(let i=0;i<7;i++)auto.observe(60);expect(auto.level).toBe("balanced");
 auto.observe(60);expect(auto.level).toBe("draft");for(let i=0;i<40;i++)auto.observe(16);expect(auto.level).toBe("balanced");
 auto.observe(999);expect(auto.level).toBe("balanced");
 const d={...DEFAULT_RENDER_DIRECTION,quality:"auto" as const};expect(effectiveQuality(d,"draft",true)).toBe("final");expect(d.quality).toBe("auto");
 const scene=new Scene(),meadow=spring(scene);meadow.update({...springDefault,mode:"圆形"},4,4);meadow.quality(1,.8);
 const meshes=meadow.root.children.filter(x=>"count" in x) as unknown as {count:number}[];
 const before=meshes.map(x=>x.count);meadow.quality(qualityBudget.draft.density,.8);const after=meshes.map(x=>x.count);
 expect(after.some((n,i)=>n<before[i]!)).toBe(true);expect(after.some((n,i)=>n===before[i]!)).toBe(true);
 meadow.quality(1,.8);expect(meshes.map(x=>x.count)).toEqual(before);meadow.dispose();expect(scene.children.length).toBe(0);
});
test("sound volume is sampled from the same master/field progress, including hold, inversion and time scrubbing",()=>{
 const old=createEmptyStoryStage();const stage=applyStoryStageOperations({...old,duration:4},[
  {kind:"update_field",changes:{mode:"横扫",start:0,end:1,progress:[{at:0,value:0},{at:.5,value:.8,ease:"hold"},{at:1,value:1}]}},
  {kind:"set_field_track",id:"nature",changes:{target:"溪谷",exit:false}},
  {kind:"set_environment_sound",id:"a",changes:{asset:pin(),gain:.5,link:"track",track_id:"nature"}},
  {kind:"set_environment_sound",id:"b",changes:{asset:pin(),gain:.5,link:"master",invert:true}},
 ]);
 expect(environmentSoundSamples(stage,0).map(a=>a.gain)).toEqual([0,.5]);
 const middle=environmentSoundSamples(stage,2);
 expect(middle[0]!.gain).toBeCloseTo(.4);expect(middle[1]!.gain).toBeCloseTo(.1);
 expect(environmentSoundSamples(stage,3)).toMatchObject([{gain:.4},{gain:middle[1]!.gain}]);
 expect(environmentSoundSamples(stage,4)[0]!.gain).toBe(.5);
 expect(environmentSoundSamples(stage,0)[0]!.gain).toBe(0);
 expect(()=>applyStoryStageOperations(stage,[{kind:"remove_field_track",id:"nature"}])).toThrow();
 expect(()=>applyStoryStageOperations(old,[{kind:"set_environment_sound",id:"x",changes:{asset:{...pin(),ref:"https://example.com/audio.wav"}}}])).toThrow();
});
test("actual actions verify pin & scope, expose candidate sample values and protect revision",async()=>{
 const app=await createApplication(root,testDir("v7-render"),false);
 try{
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  const p=await call("createProject",{name:"真实渲染测试",goal:"环境声",script:""});
  const ops=[{kind:"set_render_direction",changes:{quality:"auto",...renderPresets["自然柔光"]}},{kind:"set_environment_sound",id:"sound",changes:{asset:pin(),gain:.4,link:"constant"}}];
  const preview=await call("getStoryStage",{project_id:p.id,director:true,preview:{expected_revision:0,operations:ops},sample_seconds:[0]});
  expect(preview.stage.render_direction).toBeUndefined();expect(preview.proposed_stage.render_direction.quality).toBe("auto");expect(preview.samples[0].audio[0].gain).toBe(.4);
  const result=await call("patchStoryStage",{project_id:p.id,expected_revision:0,operations:ops});expect(result.revision).toBe(1);
  await expect(call("patchStoryStage",{project_id:p.id,expected_revision:0,operations:ops})).rejects.toThrow();
  await expect(call("patchStoryStage",{project_id:p.id,expected_revision:1,operations:[{kind:"set_environment_sound",id:"x",changes:{asset:{...pin(),sha256:"0".repeat(64)}}}]})).rejects.toThrow();
  const actual=await call("getStoryStage",{project_id:p.id,sample_seconds:[0]});expect(actual.stage.environment_audio).toHaveLength(1);
 }finally{app.reader.raw.close();app.raw.close()}
},20000);
