import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdir,mkdtemp,rm} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "playwright";
import {runFfmpeg} from "../scripts/lib/video-output.mjs";

await mkdir("work",{recursive:true});
const tmp=await mkdtemp(resolve("work/mobile-review-"));
const port=Number(process.env.DIRECTOR_MOBILE_TEST_PORT??18805),base=`http://127.0.0.1:${port}`;
const bun=process.env.DIRECTOR_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const media=resolve(tmp,"media");
await mkdir(media);
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:String(port),
 DIRECTOR_DATA_DIR:resolve(tmp,"db"),DIRECTOR_DELIVERABLES_DIR:media},stdio:["ignore","pipe","pipe"]});
let logs="";
service.stdout.on("data",c=>{logs+=c});service.stderr.on("data",c=>{logs+=c});
service.on("error",e=>{logs+=e.message});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(fn)=>{
 for(let i=0;i<80;i++){const r=await fn().catch(()=>null);if(r)return r;await sleep(200);}
 throw Error("UI not ready: "+logs);
};
async function call(action,args={}){
 const r=await fetch(base+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})});
 const v=await r.json();assert.ok(v.ok,JSON.stringify(v));return v.data;
}
const measureOnly=process.env.DIRECTOR_MOBILE_BASELINE==="1";
const tint=(color)=>{
 const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
};
const ratio=(fg,bg)=>{const a=tint(fg),b=tint(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);};
let browser;
try{
 await wait(async()=>{const r=await (await fetch(base+"/api/health")).json();return r.database===resolve(tmp,"db/app.db");});
 const {id:project_id}=await call("createProject",{name:"手机审片验收",goal:"首屏各操作都可达",script:""});
 const scene={project_id,slug:"short",intent:"fixture",style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]};
 const {id:sceneId}=await call("upsertScene",{...scene,title:"短镜头",dur_frames:18});
 const empty=(await call("createRun",{project_id,title:"空预览"})).id;
 await call("claimRun",{id:empty,claimed_by:"fixture"});await call("startRun",{id:empty});
 await call("upsertScene",{...scene,id:sceneId,title:"样片",dur_frames:480});
 const run=(await call("createRun",{project_id,title:"审片控件复测"})).id;
 await call("claimRun",{id:run,claimed_by:"fixture"});await call("startRun",{id:run});
 await runFfmpeg(["-v","error","-f","lavfi","-i","color=c=0x152b36:s=320x180:r=30","-frames:v","480","-c:v","libx264","-threads","1","-an",resolve(media,"preview.mp4")]);
 await call("addRunBatch",{run_id:run,note:"fixture",full_timeline:true,covers:["short"],responds_to:[],outputs:[{label:"测试样片",ref:"deliverables/preview.mp4"}]});
 await call("upsertLesson",{rule:"手机经验菜单试验",why:"界面回归",check_text:"保留编辑入口",triggers:["界面"],status:"candidate"});
 const executablePath=process.env.DIRECTOR_MOBILE_BROWSER||process.env.CHROMIUM_PATH;
 browser=await chromium.launch(executablePath?{executablePath}:{channel:"msedge"});
 const sizes=[];
 for(const width of [390,1440]){
  const phone=width===390;
  const context=await browser.newContext({viewport:{width,height:phone?844:900},hasTouch:phone,isMobile:phone,colorScheme:"light"});
  const page=await context.newPage();
  await page.goto(base+`/?module=runs&run=${run}`);
  const w=page.getByTestId(`review-workspace-${run}`);
  await w.getByRole("button",{name:"前进一帧",exact:true}).waitFor({timeout:15000});
  const play=w.getByRole("button",{name:"播放预览",exact:true});
  const scale=w.getByRole("button",{name:"放大时间轴"});
  const bounds=async target=>{const b=await target.boundingBox();return [Math.round(b.width),Math.round(b.height)];};
  const timeline=w.locator(".review-timeline-scroll");
  const dimensions=()=>timeline.evaluate(el=>({client:el.clientWidth,scroll:el.scrollWidth}));
  const ruler=w.locator(".review-ruler");
  await ruler.waitFor();
  const m={width,play:await bounds(play),step:await bounds(w.getByRole("button",{name:"前进一帧",exact:true})),
    zoom:await bounds(scale),timeline:await dimensions(),labels:await ruler.locator("> span").allTextContents(),
    speedInitiallyVisible:await w.getByRole("combobox",{name:"审片播放速度"}).isVisible()};
  sizes.push(m);
  if(phone&&process.env.DIRECTOR_MOBILE_EVIDENCE)await w.screenshot({path:resolve(process.env.DIRECTOR_MOBILE_EVIDENCE,`review-${measureOnly?"before":"after"}.png`)});
  if(!measureOnly){
   assert.ok(m.play[0]>0&&m.play[1]>0);
   if(phone){
    assert.ok([m.play,m.step,m.zoom].every(([x,y])=>x>=44&&y>=44),JSON.stringify(m));
    assert.equal(m.speedInitiallyVisible,false);
    assert.ok(m.timeline.scroll<=m.timeline.client+1,JSON.stringify(m));
    assert.ok(m.labels.length<9&&m.labels.includes("16s"));
    await w.getByText("播放设置",{exact:true}).click();
    await w.getByRole("combobox",{name:"审片播放速度"}).selectOption("1.5");
    await scale.click();
    await wait(async()=>{const ds=await dimensions();return ds.scroll>ds.client;});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
   } else assert.equal(m.speedInitiallyVisible,true);
   const frame=w.getByRole("spinbutton",{name:`执行单${run}当前帧`});
   const old=Number(await frame.inputValue());
   await w.getByRole("button",{name:"前进一帧",exact:true}).click();
   assert.equal(Number(await frame.inputValue()),old+1);
  }

  await context.close();
 }
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,colorScheme:"light"});
 await page.goto(base+`/?module=runs&run=${empty}`);
 const folded=page.getByText("审片与批注（尚未交付媒体）",{exact:true});
 if(await folded.isVisible())await folded.click();
 const state=page.getByTestId(`review-workspace-${empty}`).locator(".review-stage-empty").first();
 await state.waitFor({state:"attached"});
 const colors=await state.evaluate(el=>({bg:getComputedStyle(el.closest(".review-stage")).backgroundColor,fg:getComputedStyle(el.querySelector("strong")).color,secondary:getComputedStyle(el).color}));
 const contrasts=[ratio(colors.fg,colors.bg),ratio(colors.secondary,colors.bg)];
 if(!measureOnly){assert.ok(contrasts.every(x=>x>=4.5),JSON.stringify({colors,contrasts}));}
 await page.goto(base+"/?module=lessons");
 const row=page.getByText("手机经验菜单试验",{exact:true});
 await row.waitFor();
 const card=row.locator("xpath=ancestor::div[.//button[normalize-space()='编辑']][1]");
 const visible=await card.locator("button:visible,summary:visible").count();
 if(!measureOnly){
  assert.equal(visible,2);
  await card.getByText("更多操作",{exact:true}).click();
  assert.equal(await card.getByRole("button",{name:"转已验证",exact:true}).isVisible(),true);
  await card.getByRole("button",{name:"删除",exact:true}).click();
  await card.getByRole("button",{name:"取消",exact:true}).click();
  assert.equal(await row.isVisible(),true);
  await card.getByRole("button",{name:"编辑",exact:true}).click();
  assert.ok(await page.getByText("编辑经验",{exact:true}).isVisible());
 }
 console.log(JSON.stringify({sizes,contrasts,lessonActionsVisible:visible},null,2));
}finally{
 await browser?.close();
 if(service.exitCode===null&&service.pid!==undefined){service.kill();await once(service,"exit");}
 await rm(tmp,{recursive:true,force:true,maxRetries:4,retryDelay:150});
}
