import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFile, mkdir, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { mediaTool } from "../scripts/lib/media-tools.mjs";
import { testDir } from "../scripts/lib/test-work.mjs";
import { directorCall } from "../scripts/lib/director-api.mjs";
const fixture=testDir("sound-samples");
const library=resolve(fixture,"library"), folder=resolve(library,"guides/design-assets"), root=resolve("library/guides/design-assets");
const provenance=JSON.parse(await readFile(resolve(root,"real-sample-provenance.json"),"utf8"));
const builtIns=new Set(provenance.entries.map(entry=>entry.resource_id));
assert.equal(builtIns.size,11);assert.equal(provenance.entries.length,30);
await mkdir(folder,{recursive:true});
await copyFile(resolve(root,"catalog.json"),resolve(folder,"catalog.json"));
for(const item of provenance.entries){
  const file=item.ref.split("/").at(-1);
  await mkdir(resolve(folder,item.resource_id),{recursive:true});
  await copyFile(resolve(root,item.resource_id,file),resolve(folder,item.resource_id,file));
}
const deliverables=resolve(fixture,"deliverables");await mkdir(deliverables);
const port=process.env.DIRECTOR_SOUNDS_TEST_PORT??"18981",base="http://127.0.0.1:"+port;
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_LIBRARY_DIR:library,DIRECTOR_DELIVERABLES_DIR:deliverables},stdio:["ignore","pipe","pipe"]});
const stopped=new Promise(done=>service.once("close",done));let logs="", browser;
for(const stream of [service.stdout,service.stderr])stream.on("data",chunk=>logs=(logs+chunk).slice(-6000));
const call=(name,args={})=>directorCall(name,args,base);
try{
  for(let attempt=0;;attempt++){
    const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(800)}).then(res=>res.json()).catch(()=>null);
    if(health?.pid===service.pid)break;
    if(attempt>=80||service.exitCode!==null) throw Error("隔离服务未启动 "+logs);
    await delay(150);
  }
  const executablePath=process.env.DIRECTOR_TEST_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(15000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  assert.equal((await page.goto(base+"/?module=capabilities&resource=design"))?.ok(),true,"client build must be ready");
  const category=page.getByRole("group",{name:"资料分类",exact:true});
  const samples=category.getByRole("button",{name:"声音采样库",exact:true});
  const longTerm=category.getByRole("button",{name:/^长期资料/});
  await samples.click();
  assert.equal(await category.getByRole("button").count(),5);
  assert.equal(await samples.getAttribute("aria-pressed"),"true");
  assert.equal(await longTerm.getAttribute("aria-pressed"),"false");
  await longTerm.click();
  assert.equal(await longTerm.getAttribute("aria-pressed"),"true");
  await samples.click();
  const favorite=category.getByRole("button",{name:"收藏",exact:true});
  assert.equal(await page.getByRole("button",{name:"资源目录",exact:true}).count(),0);
  assert.equal(await favorite.locator(".resource-favorites-check").count(),0);
  await favorite.click();
  await page.getByRole("region",{name:"收藏",exact:true}).waitFor();
  assert.equal(await favorite.getAttribute("aria-pressed"),"true");
  assert.equal(await favorite.locator(".resource-favorites-check").textContent(),"✓");
  await favorite.click();
  assert.equal(await favorite.getAttribute("aria-pressed"),"false");
  assert.equal(await samples.getAttribute("aria-pressed"),"true","clearing favorites restores the previous shelf");
  const shelf=page.getByRole("region",{name:"声音采样库",exact:true});
  await shelf.getByRole("link",{name:"下载 wood_click_mp",exact:true}).waitFor();
  assert.equal(await shelf.getByRole("link",{name:/下载/}).count(),30);
  assert.equal(await shelf.getByRole("link",{name:"下载 金属门环三下",exact:true}).count(),0);
  await shelf.getByRole("button",{name:"音乐片段",exact:true}).click();
  await shelf.getByRole("link",{name:"下载 EWHarp_Normal_C3_v2_RR1",exact:true}).waitFor();
  assert.equal(await shelf.getByRole("link",{name:"下载 wood_click_mp",exact:true}).count(),0);
  await shelf.getByRole("button",{name:"导入采样",exact:true}).click();
  await shelf.getByLabel("音频文件").setInputFiles({name:"桌面敲击.wav",mimeType:"audio/wav",buffer:await readFile(resolve(root,"vcsl-wood","wood_click_mp.wav"))});
  await shelf.getByLabel("来源与授权").fill("测试素材：VCSL / CC0 1.0");
  await shelf.getByRole("button",{name:"保存采样",exact:true}).click();
  await shelf.getByText("已保存「桌面敲击」",{exact:true}).waitFor();
  const player=shelf.getByLabel("试听 桌面敲击",{exact:true});
  const duration=await player.evaluate(async audio=>{
    audio.load();
    await new Promise((resolve,reject)=>{
      audio.addEventListener("loadedmetadata",resolve,{once:true});
      audio.addEventListener("error",reject,{once:true});
    });
    await audio.play();audio.pause();return audio.duration;
  });
  assert.ok(duration>0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const id=(await fetch(base+"/guides/design-assets/catalog.json").then(r=>r.json())).resources.find(x=>x.title==="桌面敲击").id;
  assert.match(id,/^sample-/);
  await page.goto(base+"/?module=capabilities&resource=design&collection=sound");
  await shelf.getByRole("searchbox",{name:"搜索声音"}).fill(`[Forma:design-assets/${id}]`);
  await shelf.getByRole("link",{name:"下载 桌面敲击"}).waitFor();
  assert.equal(await shelf.getByRole("link",{name:/下载/}).count(),1);

  const {id:project_id}=await call("createProject",{name:"采样引用验收",goal:"同一采样进入四种批注",script:"镜头中出现轻敲。"});
  const {id:scene_id}=await call("upsertScene",{project_id,slug:"knock",title:"轻敲",dur_frames:24,intent:"一次敲击"});
  await page.goto(base+`/?module=plan&project=${project_id}&scene=${scene_id}`);
  const scene=page.locator(`details[data-guide-scene="${scene_id}"]`);
  await scene.getByRole("button",{name:"引用导演数据",exact:true}).click();
  await scene.getByText("引用声音采样",{exact:true}).click();
  await scene.getByRole("searchbox",{name:"搜索设计资源"}).fill("桌面敲击");
  await scene.getByRole("checkbox",{name:/桌面敲击/}).check();
  await scene.getByRole("textbox",{name:"分镜导演批注"}).fill("分镜参考敲击");
  await scene.getByRole("button",{name:"保存导演批注",exact:true}).click();
  await scene.getByRole("link",{name:"桌面敲击",exact:true}).waitFor();
  await assert.rejects(()=>call("setSceneDirectorReference",{project_id,scene_id,sound_resource_ids:["public-sign-figure"]}),/本地音频/);

  const manuscript=await call("getProject",{id:project_id});
  const version=manuscript.versions[0].id;
  const {id:run_id}=await call("createRun",{project_id,title:"采样审片"});
  await call("claimRun",{id:run_id,claimed_by:"sample-fixture"});
  execFileSync(mediaTool("ffmpeg"),["-v","error","-threads","1","-f","lavfi","-i","color=c=blue:s=160x90:r=24:d=1",
    "-f","lavfi","-i","sine=frequency=440:duration=1","-shortest","-c:v","libx264","-threads","1","-pix_fmt","yuv420p",
    "-c:a","aac",resolve(deliverables,"fixture.mp4")],{timeout:15000});
  const {batch_id}=await call("addRunBatch",{run_id,full_timeline:true,outputs:[{label:"参考",ref:"deliverables/fixture.mp4"}]});
  await call("createTextReviewNote",{project_id,range:{version_id:version,start:0,end:3},text:"文稿参考敲击",references:{design_resource_ids:[id]}});
  await call("createAnnotation",{project_id,run_id,batch_id,kind:"change",output_label:"参考",text:"画面标注参考敲击",design_resource_ids:[id],anchor:{frame:2,x:.4,y:.5,output_ref:"deliverables/fixture.mp4",media_time:null}});
  await call("createAnnotation",{project_id,run_id,batch_id,kind:"change",output_label:"参考",text:"音频标注参考敲击",design_resource_ids:[id],audio_anchor:{kind:"time",frame:4,output_ref:"deliverables/fixture.mp4"}});
  await page.goto(base+"/?module=mailbox");
  for(const text of ["分镜参考敲击","文稿参考敲击","画面标注参考敲击","音频标注参考敲击"]){
    const row=page.getByRole("listitem").filter({has:page.getByText(text,{exact:true})});
    await row.getByRole("button",{name:"详情",exact:true}).click();
    await row.getByLabel("试听 桌面敲击",{exact:true}).waitFor();
    assert.match(await row.getByRole("link",{name:"桌面敲击",exact:true}).getAttribute("href"),new RegExp(id));
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,duration,starters:builtIns.size,noteSources:4}));
}finally{
  await browser?.close();if(service.exitCode===null)service.kill();await stopped;
  await rm(fixture,{recursive:true,force:true});
}
