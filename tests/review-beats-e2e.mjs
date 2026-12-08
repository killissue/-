// After npm run build: DIRECTOR_CHROMIUM=/path/to/chromium node tests/review-beats-e2e.mjs
// FFmpeg + FFprobe required. Browser is optional; assertions always exercise real MP4 delivery.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { chromium } from "playwright";

const root = process.cwd();
const keep = process.env.DIRECTOR_BEAT_FIXTURE;
const work = keep ? resolve(keep) : mkdtempSync(resolve("work/review-beats-"));
const media = resolve(work,"deliverables");
mkdirSync(media,{recursive:true});
const reservation = createServer();
await new Promise(ok => reservation.listen(0,"127.0.0.1",ok));
const port = String(reservation.address().port);
await new Promise(ok=>reservation.close(ok));
const base = "http://127.0.0.1:" + port;
const env = {...process.env,DIRECTOR_URL:base,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(work,"data"),DIRECTOR_DELIVERABLES_DIR:media};
const server = spawn(resolve("node_modules/.bin/bun"),["runtime/server.ts"],{cwd:root,env,stdio:["ignore","ignore","inherit"]});
const file = name => resolve(media,name);
const ff = (...args) => execFileSync("ffmpeg",["-nostdin","-v","error","-xerror",...args],{maxBuffer:20_000_000,timeout:60_000});
const hash = name => createHash("sha256").update(readFileSync(file(name))).digest("hex");
const item = name => ({ref:"deliverables/"+name,sha256:hash(name)});
const frames = name => ff("-i",file(name),"-map","0:v","-f","framemd5","-").toString().split("\n").filter(row=>/^\d/.test(row)).map(row=>row.split(",").at(-1));
const audio = name => ff("-i",file(name),"-map","0:a","-f","s16le","-");
const blank = {style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]};
const call = async (action,args) => {
  const result = await (await fetch(base+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})})).json();
  if(!result.ok) throw new Error(result.error);
  return result.data;
};
const wait = async (fn, what) => {
  for(let n=0;n<120;n++){try{if(await fn())return}catch{} await new Promise(ok=>setTimeout(ok,100));}
  throw new Error("等待超时："+what);
};
const assemble = spec => {
  const path=resolve(work,"assembly.json");writeFileSync(path,JSON.stringify(spec));
  return JSON.parse(execFileSync(process.execPath,["scripts/assemble-scenes.mjs",path],{env,encoding:"utf8",timeout:60_000}));
};
const receipt = (name, picture_frame) => ({...item(name),beats:[{scene_id:"night",key:"three-eyes",words:"三双眼睛",picture:"第三双眼睛亮起",
  criterion:"说到三双时，观众能数清三双",voice_frame:90,picture_frame,tolerance_frames:2}]});
function visual(name,n,fill,activation=null){
  const eyes=(x,t)=> [x,x+16].map(left=>`drawbox=x=${left}:y=114:w=9:h=8:color=0xffc86a:t=fill:enable='gte(n,${t})'`).join(",");
  const layers = activation === null ? null :
    [
      "drawbox=x=0:y=176:w=480:h=94:color=0x101b27:t=fill",
      "drawbox=x=42:y=102:w=99:h=88:color=0x31374b:t=fill",
      "drawbox=x=68:y=127:w=31:h=49:color=0xd19548:t=fill",
      "drawbox=x=75:y=132:w=19:h=44:color=0x815739:t=fill",
      eyes(192,30),eyes(277,45),eyes(362,activation),
    ].join(",");
  ff("-f","lavfi","-i",`color=c=${fill}:s=480x270:r=30`,...(layers?["-vf",layers]:[]),"-frames:v",String(n),
    "-c:v","libx264","-threads:v","1","-pix_fmt","yuv420p",file(name));
}
let browser;
try {
  await wait(async()=>(await fetch(base+"/api/health")).ok,"导演台");
  visual("intro.mp4",30,"0x4b5980"); visual("outro.mp4",30,"0xa47d51");
  visual("night-late.mp4",210,"0x172234",180);
  visual("night-fixed.mp4",210,"0x172234",60);
  const {id:project_id}=await call("createProject",{name:"三双眼睛｜声画复查",goal:"说到三双时，观众能数清三双",script:"三双眼睛。"});
  for (const [slug,title,dur_frames] of [["intro","天黑前",30],["night","第三双亮起",210],["outro","天亮",30]])
    await call("upsertScene",{...blank,project_id,slug,title,dur_frames,intent:slug==="night"?"说到三双时，观众能数清三双":"建立时间变化"});
  const {id:run_id}=await call("createRun",{project_id});
  await call("claimRun",{id:run_id,claimed_by:"声画验收测试"});await call("startRun",{id:run_id});
  const clips={intro:item("intro.mp4"),night:item("night-late.mp4"),outro:item("outro.mp4")};
  assemble({run_id,clips,output:"deliverables/silent.mp4"});
  const speech = process.env.DIRECTOR_BEAT_SPEECH === "1";
  const input = speech ? "flite=text=Three pairs of eyes:voice=slt" : "sine=frequency=480:sample_rate=48000:duration=0.45";
  const sourcePcm=ff("-f","lavfi","-i",input,"-ac","1","-ar","48000","-f","s16le","-");
  let onset=0;
  while (onset<sourcePcm.length/2 && Math.abs(sourcePcm.readInt16LE(onset*2))<350) onset++;
  assert.ok(onset<sourcePcm.length/2,"fixture sound exists");
  const soundtrack=Buffer.alloc(9*48000*2);
  sourcePcm.copy(soundtrack,3*48000*2,onset*2);
  writeFileSync(file("voice.pcm"),soundtrack);
  ff("-i",file("silent.mp4"),"-f","s16le","-ar","48000","-ac","1","-i",file("voice.pcm"),
    "-map","0:v","-map","1:a","-c:v","copy","-c:a","aac",file("mix-seed.mp4"));
  const baseArgs = name => ({run_id,outputs:[{label:({"late.mp4":"A · 眼睛晚亮","pending.mp4":"未重测的版本","fixed.mp4":"B · 已校准"})[name] ?? name,ref:item(name).ref}],covers:["intro","night","outro"]});
  await call("addRunBatch",baseArgs("mix-seed.mp4"));
  assemble({run_id,clips,output:"deliverables/late.mp4",original_audio_from:item("mix-seed.mp4")});
  const {batch_id:first}=await call("addRunBatch",{...baseArgs("late.mp4"),narration_beats:receipt("late.mp4",210)});
  await assert.rejects(call("addRunBatch",{...baseArgs("late.mp4")}),/旧成片/);
  const replacement = name => assemble({run_id,base:{batch_id:first,ref:item("late.mp4").ref},
    replace:{night:item("night-fixed.mp4")},output:"deliverables/"+name});
  replacement("pending.mp4"); replacement("fixed.mp4");
  const pending=await call("addRunBatch",baseArgs("pending.mp4"));
  await assert.rejects(call("addRunBatch",{...baseArgs("fixed.mp4"),narration_beats:{...receipt("fixed.mp4",90),sha256:"a".repeat(64)}}),/成片内容已变/);
  await assert.rejects(call("addRunBatch",{...baseArgs("fixed.mp4"),narration_beats:receipt("fixed.mp4",241)}),/帧范围/);
  await assert.rejects(call("addRunBatch",{...baseArgs("silent.mp4"),narration_beats:receipt("silent.mp4",90)}),/有旁白/);
  const delivery=await (await fetch(base+"/api/publish-verified-video",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({batch:{...baseArgs("fixed.mp4"),narration_beats:receipt("fixed.mp4",90)}})})).json();
  assert.ok(delivery.ok,JSON.stringify(delivery));
  const state=(await call("listRuns",{run_id})).runs[0];
  const fixed=state.batches.at(-1);
  assert.equal(state.batches.length,4);
  assert.deepEqual(fixed.scene_assemblies[0].shots.map(shot=>shot.reused),[true,false,true]);
  assert.equal(fixed.narration_beats.beats[0].picture_frame,90);
  const before=frames("late.mp4"),after=frames("fixed.mp4");
  assert.equal(after.length,270);
  assert.deepEqual(after.slice(0,30),before.slice(0,30));assert.deepEqual(after.slice(-30),before.slice(-30));
  const pcm=audio("fixed.mp4");
  assert.deepEqual(pcm,audio("late.mp4"));
  // Check the actual muxed track, not just the adelay recipe. AAC may expose a tiny pre-echo.
  const info=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","a:0","-show_entries","stream=sample_rate","-of","json",file("fixed.mp4")],{encoding:"utf8"}));
  const rate=Number(info.streams[0].sample_rate);
  let firstAudible=0;
  while (firstAudible<pcm.length/2 && Math.abs(pcm.readInt16LE(firstAudible*2))<350) firstAudible++;
  assert.ok(Math.abs(firstAudible/rate-3)<0.06,"audible anchor at 3 seconds");
  const dot = (name,frame) => ff("-i",file(name),"-vf",`select=eq(n\\,${frame}),crop=2:2:364:116,format=rgb24`,"-frames:v","1","-f","rawvideo","-")[0];
  assert.ok(dot("late.mp4",209)<100 && dot("late.mp4",210)>200);
  assert.ok(dot("fixed.mp4",89)<100 && dot("fixed.mp4",90)>200);

  if (process.env.DIRECTOR_CHROMIUM) {
    browser=await chromium.launch({executablePath:process.env.DIRECTOR_CHROMIUM,headless:true,args:["--no-sandbox"]});
    const page=await browser.newPage({viewport:{width:1400,height:920}});
    const errors=[]; page.on("pageerror", e=>errors.push(e.message));
    await page.goto(base+"/?module=runs&run="+run_id);
    const review=page.getByTestId("review-workspace-"+run_id), panel=review.getByRole("region",{name:"本批次检查明细"});
    const select=review.getByRole("combobox",{name:`执行单${run_id}预览产物`});
    const frame=review.getByRole("spinbutton",{name:`执行单${run_id}当前帧`});
    const open=()=>review.getByRole("button",{name:/本批次检查/}).click();
    const close=()=>panel.getByRole("button",{name:"关闭本批次检查"}).click();
    const set = async (batch,name) => {
      await select.selectOption(batch+":deliverables/"+name);
      await wait(()=>review.locator("video").first().evaluate(el=>el.readyState>=2),"已载入版本 "+name);
    };
    await set(first,"late.mp4");await frame.fill("90");await open();
    assert.match(await panel.innerText(),/画面比旁白晚 120 帧（4 秒）/);
    if (keep) await page.screenshot({path:resolve(work,"01-late.png")});
    await panel.getByRole("button",{name:/^画面 00:/}).click();
    assert.equal(Number(await frame.inputValue()),210);
    await open();
    await panel.getByRole("button",{name:/^旁白 00:/}).click();
    assert.equal(Number(await frame.inputValue()),90);
    await set(pending.batch_id,"pending.mp4");await open();
    assert.match(await panel.innerText(),/待复查/);assert.doesNotMatch(await panel.innerText(),/晚 120 帧/);
    assert.equal(await panel.getByRole("button",{name:"播放这一段"}).count(),0);await close();
    await set(fixed.id,"fixed.mp4");await frame.fill("90");await open();
    assert.match(await panel.innerText(),/声画相差 0 帧/);
    if (keep) await page.screenshot({path:resolve(work,"02-fixed.png")});
    await panel.getByRole("button",{name:"播放这一段"}).click();
    await wait(async()=>Number(await frame.inputValue())>=119 && (await review.locator("video").first().evaluate(el=>el.paused)),"声画证据短片自动停住");
    assert.ok(Number(await frame.inputValue())<=123);
    assert.deepEqual(errors,[]);
  }
  console.log(JSON.stringify({late_frames:120,fixed_frames:0,retained_frames:60,audio_identical:true,missing_marks:"pending",browser:!!browser}));
} finally {
  await browser?.close();
  if (server.exitCode===null) { server.kill(); await new Promise(ok=>server.once("exit",ok)); }
  if (!keep) rmSync(work,{recursive:true,force:true});
}
