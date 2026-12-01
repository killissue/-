// Linux/Windows browser acceptance. Requires Chromium and local FFmpeg/FFprobe.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

await mkdir("work",{recursive:true});
const fixture=await mkdtemp(resolve("work/review-audio-")), media=resolve(fixture,"media");
await mkdir(media);
const port=process.env.DIRECTOR_REVIEW_AUDIO_PORT ?? "18881";
const endpoint="http://127.0.0.1:"+port;
const service=spawn(process.env.DIRECTOR_TEST_BUN ?? resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{
  env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:media},
  stdio:["ignore","pipe","pipe"],
});
let logs="", browser, page, passed=false;
service.stdout.on("data",b=>logs+=b);
service.stderr.on("data",b=>logs+=b);
const childExit=new Promise(done=>service.once("close",done));
const call=async(action,args,success=true)=>{
  const result=await fetch(endpoint+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})}).then(r=>r.json());
  assert.equal(result.ok,success,result.error);
  return success?result.data:result.error;
};
const ff=(...args)=>execFileSync(process.env.DIRECTOR_FFMPEG||"ffmpeg",["-v","error","-nostdin",...args],{timeout:20000,windowsHide:true});
try {
  for (let i=0;i<80;i++){
    if ((await fetch(endpoint+"/api/health").then(res=>res.json()).catch(()=>null))?.pid===service.pid) break;
    if(i===79 || service.exitCode!==null) throw new Error(logs);
    await delay(100);
  }
  const video=["-f","lavfi","-i","testsrc2=size=320x180:rate=30:duration=3"];
  ff("-f","lavfi","-i","sine=frequency=580:duration=0.8",resolve(media,"impact.wav"));
  const packFolder=resolve("library/guides/design-assets/sfx-cue-starter");
  await copyFile(resolve(packFolder,"dry-settle.wav"),resolve(media,"door.wav"));
  assert.deepEqual(await readFile(resolve(media,"door.wav")),await readFile(resolve(packFolder,"dry-settle.wav")));
  ff("-f","lavfi","-i","anoisesrc=color=pink:duration=3:seed=21",resolve(media,"wind.wav"));
  ff(...video,"-i",resolve(media,"impact.wav"),"-i",resolve(media,"door.wav"),"-i",resolve(media,"wind.wav"),
    "-filter_complex","[1:a]adelay=600:all=1[a];[2:a]adelay=800:all=1[b];[3:a]volume=0.05[c];[a][b][c]amix=inputs=3[out]",
    "-map","0:v:0","-map","[out]","-c:v","libx264","-threads","2","-pix_fmt","yuv420p","-c:a","aac",resolve(media,"mix.mp4"));
  ff(...video,"-c:v","libx264","-threads","2","-pix_fmt","yuv420p",resolve(media,"silent.mp4"));
  const {id:project_id}=await call("createProject",{name:"音轨验收",goal:"同时间叠轨",script:""});
  await call("upsertScene",{project_id,slug:"main",title:"节奏",intent:"脚步和底声",style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[],dur_frames:90});
  const {id:run_id}=await call("createRun",{project_id});
  await call("claimRun",{id:run_id,claimed_by:"test"});await call("startRun",{id:run_id});
  const outputs=[{label:"有混音的旧片",ref:"deliverables/mix.mp4"}];
  const old=await call("addRunBatch",{run_id,full_timeline:true,outputs});
  const none=await call("addRunBatch",{run_id,full_timeline:true,outputs:[{label:"静音旧片",ref:"deliverables/silent.mp4"}]});
  const incident={id:"impact",label:"脚步",start_frame:18,end_frame:42,preview_ref:"deliverables/impact.wav",peaks:[0,.4,.8,.35,.2]};
  const manifest={version:1,asset_ref:"deliverables/mix.mp4",fps:30,media_start_frame:0,media_frames:90,tracks:[
    {id:"sfx",label:"动作音效",kind:"sfx",clips:[incident,{id:"door",label:"门响",start_frame:24,end_frame:32,preview_ref:"deliverables/door.wav"}]},
    {id:"bed",label:"环境底声",kind:"ambience",clips:[{id:"bed",label:"风声",start_frame:0,end_frame:90,preview_ref:"deliverables/wind.wav"}]},
  ]};
  assert.match(await call("addRunBatch",{run_id,full_timeline:true,outputs,audio_timeline:manifest},false),/必须属于同一交付批次/);
  const fullOutputs=[...outputs,{label:"脚步试听",ref:"deliverables/impact.wav"},
    {label:"门响试听",ref:"deliverables/door.wav"},{label:"风声试听",ref:"deliverables/wind.wav"}];
  assert.match(await call("addRunBatch",{run_id,full_timeline:true,outputs:fullOutputs,audio_timeline:{...manifest,fps:60}},false),/帧率或视频覆盖/);
  const newer=await call("addRunBatch",{run_id,full_timeline:true,outputs:fullOutputs,audio_timeline:manifest});
  const run=(await call("listRuns",{run_id})).runs[0];
  assert.deepEqual(run.batches.at(-1).audio_timeline,manifest);
  const badAudio={run_id,project_id,batch_id:newer.batch_id,output_label:"有混音的旧片",kind:"change",text:"无效范围"};
  assert.match(await call("createAnnotation",{...badAudio,audio_anchor:{kind:"clip",frame:18,
    output_ref:"deliverables/mix.mp4",track_id:"bed",clip_id:"impact"}},false),/片段不属于/);
  assert.match(await call("createAnnotation",{...badAudio,audio_anchor:{kind:"time",frame:90,output_ref:"deliverables/mix.mp4"}},false),/超出批次范围/);
  assert.match(await call("createAnnotation",{...badAudio,audio_anchor:{kind:"time",frame:18,output_ref:"deliverables/silent.mp4"}},false),/对应所选批次/);
  const notRegistered=await fetch(endpoint+`/api/review-audio?run=${run_id}&batch=${old.batch_id}&ref=deliverables/silent.mp4`);
  assert.equal(notRegistered.status,404);
  const bin=process.env.DIRECTOR_REVIEW_AUDIO_BROWSER;
  browser=await chromium.launch(bin?{executablePath:bin,args:["--no-sandbox","--autoplay-policy=no-user-gesture-required"]}:{channel:"msedge",headless:true});
  page=await browser.newPage({viewport:{width:1440,height:970}});
  page.setDefaultTimeout(12000);
  const errors=[];let probes=0;
  page.on("pageerror",error=>errors.push(error.message));
  page.on("request",req=>{if(new URL(req.url()).pathname==="/api/review-audio")probes++});
  await page.context().grantPermissions(["clipboard-read","clipboard-write"],{origin:endpoint});
  const packName="音效基础包 · 四个动作提示";
  await page.goto(endpoint+"/?module=capabilities&resource=design");
  const library=page.getByRole("region",{name:"设计资料库",exact:true});
  await library.getByRole("combobox",{name:"资源类型",exact:true}).selectOption("sound");
  const card=library.locator(".motion-resource-card").filter({hasText:packName});
  await card.locator("summary").click();
  const player=card.getByLabel("试听 干落点",{exact:true});
  await player.evaluate(audio=>audio.play());
  await page.waitForFunction(()=>[...document.querySelectorAll('.motion-sound-previews audio')].some(a=>a.currentTime>0));
  await player.evaluate(audio=>audio.pause());
  const favorite=library.getByRole("button",{name:"收藏 "+packName,exact:true});
  await favorite.click();
  await library.getByRole("button",{name:"已收藏资料",exact:true}).click();
  await favorite.waitFor();
  assert.equal(await favorite.getAttribute("aria-pressed"),"true");
  assert((await call("getLibraryFavorites",{})).resource_ids.includes("sfx-cue-starter"));
  await card.getByRole("button",{name:"复制创作引用",exact:true}).click();
  assert((await page.evaluate(()=>navigator.clipboard.readText())).includes("/guides/design-assets/sfx-cue-starter/dry-settle.wav"));
  const res=await fetch(endpoint+"/guides/design-assets/sfx-cue-starter/dry-settle.wav",{headers:{Range:"bytes=0-11"}});
  assert.equal(res.status,206);assert.match(res.headers.get("content-type")??"",/^audio\//);
  assert.equal(Buffer.from(await res.arrayBuffer()).toString("utf8",0,4),"RIFF");
  await page.goto(endpoint+`/?module=runs&run=${run_id}`);
  const review=page.getByTestId("review-workspace-"+run_id), view=review.getByRole("group",{name:"时间轴视图"});
  const frame=review.getByRole("spinbutton",{name:`执行单${run_id}当前帧`});
  const asset=review.getByRole("combobox",{name:`执行单${run_id}预览产物`});
  const ruler=review.getByRole("slider",{name:"审片播放头"});
  await asset.selectOption(`${newer.batch_id}:deliverables/mix.mp4`);
  await frame.fill("31");
  await review.getByRole("button",{name:"放大时间轴"}).click();
  await view.getByRole("button",{name:"音频",exact:true}).click();
  assert.equal(await ruler.getAttribute("aria-valuenow"),"31");
  assert.equal(await review.locator(".review-zoom span").innerText(),"2×");
  assert.equal(probes,0);
  const fx=review.getByRole("group",{name:"动作音效",exact:true});
  const first=fx.getByRole("button",{name:/脚步/}), second=fx.getByRole("button",{name:/门响/});
  await first.waitFor();
  const a=await first.boundingBox(),b=await second.boundingBox();
  assert.ok(a&&b&&b.y>a.y&&b.x<a.x+a.width,"overlapping sounds stacked in real horizontal ranges");
  assert.equal(await first.locator("svg line").count(),5);
  await review.getByRole("group",{name:"环境底声",exact:true}).getByRole("button",{name:/风声/}).waitFor();
  await first.click();
  assert.equal(await ruler.getAttribute("aria-valuenow"),"18");
  await review.getByRole("button",{name:"试听片段",exact:true}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll(".review-audio-selected audio")].some(a=>a.currentTime>0));
  await review.getByRole("button",{name:"停止试听",exact:true}).click();
  assert.equal(await review.locator(".review-audio-selected audio").evaluate(node=>node.paused),true);
  await review.getByRole("button",{name:"试听片段",exact:true}).click();
  const playingPreview=await review.locator(".review-audio-selected audio").elementHandle();
  await view.getByRole("button",{name:"画面",exact:true}).click();
  assert.equal(await playingPreview.evaluate(node=>node.paused),true);
  assert.equal(await ruler.getAttribute("aria-valuenow"),"18");
  assert.equal(await review.getByRole("group",{name:"批次音轨"}).count(),0);
  await view.getByRole("button",{name:"音频",exact:true}).click();
  await frame.fill("28");
  const audioDraft=review.getByRole("textbox",{name:`执行单${run_id}音频批注内容`});
  const markTime=review.getByRole("button",{name:"标记当前时间",exact:true});
  await markTime.click();
  await audioDraft.fill("0.93 秒附近整体声音稍弱");
  await review.getByRole("button",{name:"保存批注",exact:true}).click();
  const timeMarker=review.getByRole("button",{name:/定位第 28 帧音频批注 #/});
  await timeMarker.waitFor();
  // Footstep and door overlap; target only the door, never the first sound under the playhead.
  await second.click();
  await review.getByRole("button",{name:"标记这条音效",exact:true}).click();
  await audioDraft.fill("只替换门响，脚步和风声保留");
  await review.getByText("引用音效包",{exact:true}).click();
  const packInput=review.getByRole("checkbox",{name:/音效基础包 · 四个动作提示/});
  await packInput.check();
  await review.getByRole("button",{name:"保存批注",exact:true}).click();
  await review.getByText("音效 · 动作音效 / 门响",{exact:false}).first().waitFor();
  const clipMarker=review.getByRole("button",{name:/定位第 24 帧音频批注 #/});
  await clipMarker.waitFor();
  const noteList=(await call("listAnnotations",{run_id})).annotations;
  const timeNote=noteList.find(note=>note.text.startsWith("0.93"));
  const clipNote=noteList.find(note=>note.text.startsWith("只替换"));
  assert.deepEqual(timeNote.audio_anchor,{kind:"time",frame:28,output_ref:"deliverables/mix.mp4"});
  assert.deepEqual(clipNote.audio_anchor,{kind:"clip",frame:24,output_ref:"deliverables/mix.mp4",track_id:"sfx",clip_id:"door"});
  assert.deepEqual(clipNote.design_resources,[{id:"sfx-cue-starter",title:packName}]);
  assert.equal(clipNote.anchor,null); assert.equal(timeNote.anchor,null);
  const context=await call("getRunFocus",{run_id,annotation_id:clipNote.id});
  assert.deepEqual(context.annotation.design_resources,clipNote.design_resources);
  assert.equal(context.target.kind,"audio");
  assert.equal(context.target.clip.label,"门响");
  assert.equal(context.target.clip.preview_ref,"deliverables/door.wav");
  assert.equal(context.source.batch_id,newer.batch_id);
  assert(!JSON.stringify(context).includes("脚步试听"));
  const revision=await call("getRunRevisionPlan",{run_id,annotation_ids:[timeNote.id,clipNote.id]});
  assert.deepEqual(revision.targets[String(clipNote.id)],context.target);
  assert.equal(revision.targets[String(timeNote.id)].anchor.frame,28);
  const backup=await call("exportAll",{include_logs:false});
  assert.deepEqual(JSON.parse(backup.json).annotations.find(a=>a.id===clipNote.id).audio_anchor,clipNote.audio_anchor);
  await call("importAll",{json:backup.json});
  assert.deepEqual((await call("listAnnotations",{run_id})).annotations.find(a=>a.id===clipNote.id).audio_anchor,clipNote.audio_anchor);
  await page.reload();
  await review.locator(".review-annotation-list button").filter({hasText:"只替换门响"}).click();
  assert.equal(await view.getByRole("button",{name:"音频",exact:true}).getAttribute("aria-pressed"),"true");
  assert.equal(await ruler.getAttribute("aria-valuenow"),"24");
  assert.equal(await second.getAttribute("data-note-selected"),"true");
  assert.equal(await first.getAttribute("data-note-selected"),null);
  assert.match(await second.getAttribute("aria-label"),/1 条音频批注/);
  await timeMarker.click();
  assert.equal(await ruler.getAttribute("aria-valuenow"),"28");
  await view.getByRole("button",{name:"画面",exact:true}).click();
  assert.equal(await timeMarker.count(),0);
  assert.equal(await clipMarker.count(),0);
  assert.equal(probes,0);
  await asset.selectOption(`${old.batch_id}:deliverables/mix.mp4`);
  await view.getByRole("button",{name:"音频",exact:true}).click();
  const mix=review.getByRole("button",{name:/成片混音 · 无分轨/});
  await mix.waitFor(); await mix.click();
  assert.equal(await review.getByRole("button",{name:"标记这条音效",exact:true}).count(),0);
  await frame.fill("30");
  await markTime.click(); await audioDraft.fill("旧混音听上去偏闷");
  await review.getByRole("button",{name:"保存批注",exact:true}).click();
  await review.getByRole("button",{name:/定位第 30 帧音频批注 #/}).waitFor();
  assert.equal(await timeMarker.count(),0,"marks belong to the original batch even when two batches use the same file");
  await asset.selectOption(`${none.batch_id}:deliverables/silent.mp4`);
  await review.getByText("这份视频没有音轨。",{exact:true}).waitFor();
  assert.equal(await markTime.isDisabled(),true);
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await view.getByRole("button",{name:"画面",exact:true}).click();
  assert.equal(await view.getByRole("button",{name:"画面",exact:true}).getAttribute("aria-pressed"),"true");
  assert.deepEqual(errors,[]);
  passed=true;
  console.log("通过：音效包分类、试听、收藏、复制引用、导入影片；同时间音效独立标记、按时间标记、精简交接、备份复原、旧片混音/静音和手机布局。");
} finally {
  if (!passed) {
    if(page)await page.screenshot({path:resolve(fixture,"failure.png")}).catch(()=>{});
    console.error(logs,fixture);
  }
  await browser?.close();
  if(service.exitCode===null) service.kill();
  await childExit;
  if(passed) await rm(fixture,{recursive:true,force:true});
}
