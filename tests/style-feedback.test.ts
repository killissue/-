import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import { testDir } from "../scripts/lib/test-work.mjs";
import {expect,test} from "bun:test";
import { rmSync } from "node:fs";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {parseDirectorArgs} from "../scripts/director-args.mjs";
import {runFfmpeg} from "../scripts/lib/video-output.mjs";
import {stageSummary} from "../shared/stage-summary.mjs";
import {firstVerified} from "../server/src/actions/lib/stage-style";
import {allowsTrialSize,inspectStyleVideo} from "../server/src/actions/lib/style-observation";
import {revisionScope} from "../server/src/actions/lib/revision-scope";
import pack from "../runtime/lesson-packs/cross-scene-focus-20261212/lessons.json";

const root=resolve(import.meta.dir,"..");
const fixture=()=>testDir("style-feedback");

test("compact handoff advertises counts and requests just one stage",()=>{
  const args=["context","--run","2","--stage","direction"];
  expect(parseDirectorArgs([...args,"--scene","end"])).toMatchObject({styleStage:"direction",sceneId:"end"});
  expect(parseDirectorArgs([...args,"--annotation","3"])).toMatchObject({styleStage:"direction",annotationId:3});
  for(const extra of [[],["--full"],["--scene","end","--stage","script"]])
    expect(()=>parseDirectorArgs([...args,...extra])).toThrow();
  expect(()=>parseDirectorArgs(["context","--run","2","--scene","end","--stage","unknown"])).toThrow();
  expect(stageSummary(null)).toEqual({});
  expect(stageSummary({stage_style:{visual:[{rule:"hidden"}]},stage_style_unavailable:[{stage:"visual",id:4}]}))
    .toEqual({style_summary:[{stage:"visual",count:1,unavailable:1}]});
});

test("lazy evidence lookup refills invalid matches without scanning the tail",async()=>{
  const seen:number[]=[];
  const picks=await firstVerified(Array.from({length:100},(_,i)=>i),async items=>{
    seen.push(...items);
    return items.filter(i=>i!==0&&i!==2);
  });
  expect(picks).toEqual([1,3,4]);
  expect(seen).toEqual([0,1,2,3,4]);
});

test("explicit feedback ranks equal relevance, can be reversed, and expires with a rule edit",async()=>{
  const dir=fixture(), app=await createApplication(root,dir,false);
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try {
    const project=async(name:string)=>(await call("createProject",{name,goal:"",script:""})).id;
    const project_id=await project("已用项目"), other=await project("新题材");
    const lesson={status:"verified",style_stage:"visual",triggers:["留白"],why:"突出主体",check_text:"边缘干净"};
    const a=(await call("upsertLesson",{...lesson,rule:"留白放在左侧"})).id;
    const b=(await call("upsertLesson",{...lesson,rule:"留白放在右侧"})).id;
    const recommend=async(query="留白")=>(await call("getProjectDesignStack",{project_id:other,style_preview:{stage:"visual",query}})).style_recommendation.suggestions;
    const picks=await recommend();
    expect(picks[0].id).toBe(b);
    const save=(expected_version:number,style_preferences:Record<string,string>)=>call("setProjectDesignStack",{
      project_id,expected_version,style_preferences,style_selection:{visual:[a,b]},
      style_digests:Object.fromEntries(picks.map((p:{id:number;digest:string})=>[p.id,p.digest])),
    });
    await expect(save(0,{9999:"more"})).rejects.toThrow("已选");
    await save(0,{[a]:"more"});
    expect((await recommend())[0]).toMatchObject({id:a,preference:{more:1,less:0}});
    expect((await recommend("留白 右侧"))[0].id).toBe(b);
    await save(1,{[a]:"less"});
    expect((await recommend())[0].id).toBe(b);
    await save(2,{});
    expect((await recommend())[1].preference).toBeUndefined();
    await save(3,{[a]:"more"});
    await call("upsertLesson",{...lesson,id:a,rule:"留白放在上方"});
    expect((await recommend())[0].id).toBe(b);
    const {key,...entry}=pack.entries[0]!;
    expect(key).toBe("anchor-label-across-scene");
    const {id}=await call("upsertLesson",entry);
    const contains=async(q:string)=>(await recommend(q)).some((item:{id:number})=>item.id===id);
    for(const q of ["换到海岸，字幕继续显示","镜头拉远，地名保持原位","那行字留在原处"])expect(await contains(q)).toBe(true);
    for(const q of ["不要主标签","主标签不要保留","全屏转场，移除标题","两段主题不同，换场后删除主标签"])
      expect(await contains(q)).toBe(false);
  } finally {app.reader.raw.close();app.raw.close();releaseTestDatabaseHandles(); rmSync(dir,{recursive:true,force:true});}
});

test("native frames retain a one-frame loss even in a portrait clip",async()=>{
  expect(allowsTrialSize(1080,1920)).toBe(true);
  expect(allowsTrialSize(1920,1080)).toBe(true);
  expect(allowsTrialSize(1920,1081)).toBe(false);
  const dir=fixture(),path=resolve(dir,"trial.mp4");
  try{
    await runFfmpeg(["-v","error","-f","lavfi","-i","color=c=white:s=90x160:r=30:d=2",
      "-vf","drawbox=x=20:y=50:w=50:h=60:color=black:t=fill:enable='eq(n,42)'","-c:v","libx264",path]);
    const {observation}=await inspectStyleVideo(path,{first_frame:35,end_frame:50,roi:[.45,.48,.1,.06]});
    expect(observation).toMatchObject({frames:60,region:{changed_frames:1,first_changed:[42]}});
    expect(observation.quiet_tail_ms).toBe(533);
    await expect(inspectStyleVideo(path,{first_frame:35,end_frame:70,roi:[0,0,1,1]})).rejects.toThrow("超出");
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("review cut boundaries, use the existing assembly gate, and never infer safe reuse",()=>{
  const shots=[{id:"a",dur:30},{id:"b",dur:24},{id:"c",dur:30}];
  const scope=revisionScope(shots,["b"],true,true,false);
  expect(scope).toMatchObject({mode:"local_candidate",boundaries:[{before:29,after:30},{before:53,after:54}]});
  expect(revisionScope(shots,["b"],true,true,true).review_scenes).toEqual(["a","b","c"]);
  expect(revisionScope(shots,["b"],true,false,false).mode).toBe("review");
  expect(revisionScope([{...shots[0]!,carry:{out:"手上有杯子"}},...shots.slice(1)],["b"],true,true,false).review_scenes).toEqual(["a","b"]);
  expect(revisionScope([{...shots[0]!,transition_to_next:{}},...shots.slice(1)],["b"],true,true,false).mode).toBe("continuous");
});
