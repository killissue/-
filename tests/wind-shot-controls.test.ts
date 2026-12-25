import {expect,test} from "bun:test";
import {copyFileSync,mkdirSync,appendFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {inspectShot} from "../server/src/actions/lib/shot-controls";
import {shotFiles} from "../shared/shot-files.mjs";
import {shotAdapters,defaultShotTitle} from "../shared/shot-adapters";
import {defaults} from "../shared/live-preview";
import {sketchDocumentSchema} from "../shared/design-sketch";
import {applyScripts} from "../shared/sketch-scripts";
import {defaultWind} from "../shared/sketch-wind";
import {windShotDocument,windShotFrame,windShotGlyphs} from "../shared/wind-title-shot";
import reference from "../library/guides/design-assets/wind-title/canvas.json";

const root=resolve(import.meta.dir,"..");
test("same native wind evaluation on real reference, coherent new 1–7 glyph layouts and control coupling",()=>{
  const original=sketchDocumentSchema.parse(reference.sketch);
  const glyphs=windShotGlyphs(defaultShotTitle);
  expect(glyphs.map(g=>g.text).join("")).toBe(defaultShotTitle);
  expect(windShotDocument(glyphs,defaultWind)).toEqual(original);
  expect(defaults(shotAdapters["wind-title"])).toEqual(defaultWind);
  for(const frame of [0,1,5,20,32,59,90,143,144]){
    const a=applyScripts(original,original.keyframes[0]!,frame);
    const b=windShotFrame(glyphs,frame,defaultWind);
    expect(b.shapes).toEqual(a.shapes);
  }
  for(const title of ["字","星海漫游","天地玄黄宇宙洪","A8B"]){
    const chars=windShotGlyphs(title);
    expect(chars.map(g=>g.text).join("")).toBe(title);
    expect(sketchDocumentSchema.safeParse(windShotDocument(chars,defaultWind)).success).toBe(true);
    for(const g of chars)expect(g.x>=0&&g.x+g.w<=100.00001).toBe(true);
    const altered={...defaultWind,wind:1.3};
    expect(windShotFrame(chars,0,defaultWind)).toEqual(windShotFrame(chars,0,altered));
    expect(windShotFrame(chars,35,defaultWind).shapes).not.toEqual(windShotFrame(chars,35,altered).shapes);
    const layers=windShotFrame(chars,35,defaultWind).shapes;
    const fade=windShotFrame(chars,35,{...defaultWind,fade:.15}).shapes;
    expect(layers.filter(x=>!x.id.includes("-shadow-"))).toEqual(fade.filter(x=>!x.id.includes("-shadow-")));
  }
  for(const invalid of ["","一二三四五六七八","<svg>","../font","A B","🌈"])expect(()=>windShotGlyphs(invalid)).toThrow();
});

test("frozen title data, source closure, control domains and partial proof through actual actions",async()=>{
  const old=process.env.DIRECTOR_SHOT_CONTROLS;
  process.env.DIRECTOR_SHOT_CONTROLS="1";
  const app=await createApplication(root,testDir("wind-control-db"),false);
  const call=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
  try {
    const {id:project_id}=await call("createProject",{name:"标题试改",goal:"风吹标题",script:"",keyword_hints:false});
    await call("upsertScene",{project_id,slug:"intro",title:"开场",intent:"开场",dur_frames:45});
    await call("upsertScene",{project_id,slug:"heading",title:"风吹文字",intent:"风吹标题",dur_frames:145});
    const bind=(title?:string,extra={})=>call("createRun",{project_id,keyword_hints:false,
      shot_bindings:[{scene_id:"heading",adapter:"wind-title",...(title!==undefined&&{title}),...extra}]});
    for(const bad of ["<svg>","过长的标题不允许八","A B","../x"])await expect(bind(bad)).rejects.toThrow();
    await expect(bind("星海",{values:{wind:1.31}})).rejects.toThrow(/步长/);
    await expect(bind("字",{values:{overlap:.9}})).rejects.toThrow(/单字/);
    await expect(bind("星海",{scene_id:"intro"})).rejects.toThrow(/时钟/);
    await expect(bind("星海",{adapter:"shell"})).rejects.toThrow();
    const original=await bind(),custom=await bind("星海漫游"),single=await bind("字");
    const source={run_id:custom.id,scene_id:"heading"};
    const focus=await call("getRunFocus",source);
    const info=await call("listShotControls",source);
    expect(focus.editability.status).toBe("bound");
    expect(info).toMatchObject({title:"星海漫游",adapter:"wind-title",fps:30,global_span:[45,190],scene_span:[0,145]});
    expect(info.controls.map((c:any)=>c.key)).toEqual(["wind","overlap","shadowDepth","fade"]);
    expect((await call("listShotControls",{...source,run_id:original.id})).title).toBe(defaultShotTitle);
    expect((await call("listShotControls",{...source,run_id:single.id})).controls.map((c:any)=>c.key)).not.toContain("overlap");
    const args={...source,object_id:"glyphs",control:"wind",intent:"只调整风力",expected_revision:info.revision,timebase:"scene",fps:30,
      span:[0,60],variants:[.5,1.3],preserve:["background","camera"],target:"canvas"};
    const plan=await call("planShotChange",args);
    expect(plan.preview).toMatchObject({scene:"wind-title",title:"星海漫游",base:defaultWind,
      trials:[{...defaultWind,wind:.5},{...defaultWind,wind:1.3}]});
    expect(plan.effect_span).toEqual([1,145]);
    expect(plan.unverified_spans).toEqual([[60,145]]);
    await expect(call("planShotChange",{...args,preserve:["shadow"]})).rejects.toThrow(/冲突/);
    await expect(call("planShotChange",{...args,span:[0,91]})).rejects.toThrow(/3 秒/);
    const singleInfo=await call("listShotControls",{...source,run_id:single.id});
    await expect(call("planShotChange",{...args,run_id:single.id,expected_revision:singleInfo.revision,control:"overlap"})).rejects.toThrow(/单字/);
    const run=(await call("listRuns",{run_id:custom.id})).runs[0];
    const frozen=JSON.parse(run.task_pack_json).shot_bindings;
    const scene={id:"heading",start:45,dur:145};
    // Falsification without changing the underlying immutable digest.
    expect((await inspectShot(root,[{...frozen[0],title:"新的标题"}],scene,30)).summary.status).toBe("stale");
    const copy=testDir("wind-source-closure");
    for(const path of shotFiles("wind-title")){
      const target=resolve(copy,path);
      mkdirSync(dirname(target),{recursive:true});copyFileSync(resolve(root,path),target);
    }
    expect((await inspectShot(copy,frozen,scene,30)).summary.status).toBe("bound");
    appendFileSync(resolve(copy,"shared/sketch-wind.ts"),"\n// modified native engine");
    expect((await inspectShot(copy,frozen,scene,30)).summary.status).toBe("stale");
  } finally {
    if(old===undefined)delete process.env.DIRECTOR_SHOT_CONTROLS;else process.env.DIRECTOR_SHOT_CONTROLS=old;
    app.reader.raw.close();app.raw.close();
  }
});
