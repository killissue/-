import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import type { CreativeDraftResult } from "../shared/creative-draft-operation";
import type { SketchDocument,SketchShape } from "../shared/design-sketch";

const shape:SketchShape={id:"box",name:"示例",kind:"rect",x:10,y:10,w:20,h:20,rotation:0,fill:"#9bb1d5",stroke:"#bbbbbb",border:false,
 shadow:false,opacity:100,text:"",note:"",locks:{position:true,color:false,order:false}};
const sketch:SketchDocument={title:"画布",anchor:null,aspect:"wide",fps:30,frames:18,keyframes:[
 {id:"start",frame:0,background:"#224466",lockBackground:true,note:"",shapes:[shape]},
]};
const board="| 镜头与时间 | 旁白 | 画面动作 |\n|---|---|---|\n| 1 0-2 | 看前面 | 镜头推进 |";
test("AI operates existing drafts via guarded versions, scene hashes, sketch revisions and atomic studio operations",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("creative-draft"),false);
  const call=async<T>(name:string,args:unknown)=>(await app.call(name,args)).data as T;
  try {
    const {id:project_id}=await call<{id:number}>("createProject",{name:"创作",goal:"",script:"底稿"});
    const {id:other}=await call<{id:number}>("createProject",{name:"其它项目",goal:"",script:"无关"});
    const operate=(target:string,intent:string,extra:Record<string,unknown>={})=>call<CreativeDraftResult>("operateCreativeDraft",{project_id,target,intent,...extra});
    const read=(target:string,extra:Record<string,unknown>={})=>operate(target,"read",extra);
    const apply=(target:string,edit:Record<string,unknown>)=>operate(target,"apply",{edit});
    const first=await read("manuscript");
    const text={kind:"save_version",expected_version_id:first.locator.version_id,script:"  新稿\n最后一行\n",change_reason:"调整镜头起点"};
    expect((await apply("manuscript",text)).locator.version_no).toBe(2);
    expect((await read("manuscript")).state?.script).toBe(text.script);
    await expect(apply("manuscript",text)).rejects.toThrow();
    await expect(apply("studio",text)).rejects.toThrow("必须传入与目标一致");
    const story=await apply("storyboard",{kind:"sync_storyboard",expected_version_no:2,markdown:board});
    expect(story.applied).toBe(true);
    expect(story.locator.storyboard_hash).toMatch(/^[a-f0-9]{64}$/);
    const unchanged=await apply("storyboard",{kind:"sync_storyboard",expected_version_no:2,markdown:board});
    expect(unchanged.applied).toBe(false);
    const one=await read("storyboard");
    expect(one.locator.storyboard_hash).toBe(story.locator.storyboard_hash);
    const edit={kind:"update_scene",scene_id:one.locator.scene_id,expected_scene_revision:one.locator.scene_revision,changes:{camera:"沿墙从左往右"}};
    expect((await apply("storyboard",edit)).locator.scene_revision).not.toBe(one.locator.scene_revision);
    await expect(apply("storyboard",edit)).rejects.toThrow("分镜已有变化");
    expect((await read("storyboard")).locator.storyboard_hash).not.toBe(story.locator.storyboard_hash);
    const changed=await read("storyboard",{scene_id:one.locator.scene_id});
    expect(changed.state?.scenes).toMatchObject([{camera:"沿墙从左往右",dur_frames:60}]);
    await expect(call("operateCreativeDraft",{project_id:other,target:"storyboard",intent:"apply",edit})).rejects.toThrow("不属于");
    await expect(call("operateCreativeDraft",{project_id:other,target:"storyboard",intent:"read",scene_id:one.locator.scene_id})).rejects.toThrow("不属于");
    app.raw.query("UPDATE scenes SET slug='' WHERE id=?").run(one.locator.scene_id!);
    await call("listScenes",{project_id,read_only:true});
    expect(app.raw.query("SELECT slug FROM scenes WHERE id=?").get(one.locator.scene_id!)).toEqual({slug:""});

    const canvas={kind:"put_sketch",expected_revision:0,expected_sketch_revision:null,sketch_id:"draft",sketch};
    await expect(call("applyDesignSpace",{project_id,expected_revision:0,actor:"ai",operation:{kind:"sketch",sketch_id:"draft",sketch}})).rejects.toThrow("草图由用户保存");
    expect((await apply("canvas",canvas)).locator).toMatchObject({sketch_id:"draft",sketch_revision:1});
    const saved=await read("canvas",{sketch_id:"draft"});
    expect(saved.state?.sketches).toMatchObject([{id:"draft",revision:1,sketch}]);
    await expect(apply("canvas",{...canvas,expected_revision:1})).rejects.toThrow("草图目标已有变化");
    const lockedMove={...sketch,keyframes:[{...sketch.keyframes[0]!,shapes:[{...shape,x:25}]}]};
    await expect(apply("canvas",{...canvas,expected_revision:1,expected_sketch_revision:1,sketch:lockedMove})).rejects.toThrow("锁定的位置");
    expect(await read("canvas",{sketch_id:"draft"})).toEqual(saved);
    const updated={...sketch,title:"重命名"};
    expect((await apply("canvas",{...canvas,expected_revision:1,expected_sketch_revision:1,sketch:updated})).revision).toBe(2);

    expect((await apply("studio",{kind:"build_environment",expected_revision:0,preset:"room"})).locator.stage_revision).toBe(1);
    await expect(apply("studio",{kind:"build_environment",expected_revision:1,preset:"street"})).rejects.toThrow("不能直接覆盖");
    const current=await read("studio");
    const change={kind:"update_scene",changes:{title:"新的排练场景"}};
    await expect(apply("studio",{kind:"patch_stage",expected_revision:1,operations:[change,{kind:"remove_object",id:"non-existent"}]})).rejects.toThrow("找不到");
    expect(await read("studio")).toEqual(current);
    expect((await apply("studio",{kind:"patch_stage",expected_revision:1,operations:[change]})).revision).toBe(2);
    expect((await read("studio")).state?.stage).toMatchObject({title:"新的排练场景"});
    await expect(apply("studio",{kind:"patch_stage",expected_revision:1,operations:[change]})).rejects.toThrow("已有新修订");
  } finally {app.reader.raw.close();app.raw.close();}
});
