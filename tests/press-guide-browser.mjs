import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir,writeFile,readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { testDir } from "../scripts/lib/test-work.mjs";
import { renderBrowser } from "../scripts/lib/media-tools.mjs";

const fixture=testDir("press-guide");
const port=18788,base="http://127.0.0.1:"+port;
const dir=resolve(fixture,"deliverables");
await mkdir(dir);
const bun=process.env.DIRECTOR_BUN||(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const server=spawn(bun,["runtime/server.ts"],{windowsHide:true,env:{...process.env,DIRECTOR_PORT:String(port),
  DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:dir}});
let log="",browser;
server.stderr.on("data",data=>log+=data);
server.stdout.on("data",data=>log+=data);
async function call(action,args) {
  const reply=await fetch(base+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})});
  const result=await reply.json();
  assert.ok(result.ok,action+" "+result.error);
  return result.data;
}
try {
  for(let i=0;i<=200;i++){
    if(await fetch(base+"/api/health").then(res=>res.ok).catch(()=>false)) break;
    assert.ok(i!==200,log);
    await new Promise(r=>setTimeout(r,200));
  }
  const {id:project_id}=await call("createProject",{name:"回声 · Resonance",script:"",goal:"用光柱的起伏表现音色的变化"});
  await call("setProjectFps",{project_id,fps:24});
  const {id:scene_id}=await call("upsertScene",{project_id,title:"光柱成环",slug:"ring",dur_frames:96,intent:"随乐曲重音展开五层光环",motion:"由线成环，错峰回弹"});
  await call("upsertScene",{project_id,title:"余音渐弱",slug:"hold",dur_frames:48,intent:"保留一圈微光，画面静止"});
  browser=await chromium.launch({headless:true,executablePath:renderBrowser()});
  const page=await browser.newPage({viewport:{width:1366,height:1000},deviceScaleFactor:1.5});
  page.setDefaultTimeout(45000);
  const shots=process.env.DIRECTOR_MOTION_SHOTS;
  if(shots)await mkdir(shots,{recursive:true});
  const capture=async(name,area=page)=>{
    if(!shots)return;
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForTimeout(450);
    await area.screenshot({path:resolve(shots,name+".png")});
  };
  const label=name=>page.getByLabel(name,{exact:true});
  try {
    await page.goto(base+"/?module=settings",{waitUntil:"domcontentloaded"});
    await page.getByText("工作台布局",{exact:true}).first().waitFor();
    assert.equal(await label("默认动效基准").count(),0);
    await page.goto(base+"/?module=plan&project="+project_id+"#plan-guides");
    const directory=page.locator("#plan-guides");
    const search=label("搜索场景参考指南");
    if(shots){
      await directory.getByText(/第一根光柱/).waitFor();
      await directory.evaluate(e=>e.scrollIntoView({block:"start"}));
      await capture("directory",directory);
    }
    await search.fill("Press Play");
    const guide=directory.locator('[data-guide-index="scene/press-play"]');
    await guide.getByText(/第一根光柱/).waitFor();
    const attach=guide.getByRole("button",{name:/挂载指南 Press Play/});
    const card=page.locator('[data-guide-scene="'+scene_id+'"]');
    const header=card.locator(":scope > summary");
    await attach.click();
    await header.click();
    await header.getByText(/1 篇指南/).waitFor();
    if(!await card.evaluate(e=>e.open))await header.click();
    const attached=card.getByRole("list",{name:"已挂载指南"});
    await attached.getByText(/第一根光柱/).waitFor();
    assert.equal(await label("全片动效基准").count()+await label("本场景动效基准").count(),0);
    const {id:run_id}=await call("createRun",{project_id});
    const focus=scene_id=>call("getRunFocus",{run_id,scene_id});
    assert.match((await focus("ring")).guidance.items[0].excerpt,/Press Play/);
    assert.equal((await focus("hold")).guidance,undefined);
    if(shots){
      for(const [name,width,height] of [["desktop",1280,1190],["phone",390,844]]){
        await page.setViewportSize({width,height});
        await directory.evaluate(e=>e.scrollIntoView({block:"start"}));
        await capture(name);
        await capture(name+"-guide",directory);
        await attached.evaluate(e=>e.scrollIntoView({block:"center"}));
        await capture(name+"-scene",card);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
    }
    await card.getByRole("button",{name:/取消挂载 Press Play/}).click();
    await card.getByText("暂无参考",{exact:true}).waitFor();
    const next=await call("createRun",{project_id});
    assert.equal((await call("getRunFocus",{run_id:next.id,scene_id:"ring"})).guidance,undefined);
    assert.match((await focus("ring")).guidance.items[0].excerpt,/Press Play/);
    const file=resolve(fixture,"request.json"),folder=resolve(fixture,"output");
    await writeFile(file,JSON.stringify({run_id,scene_id:"ring",scene:"resonance",scale:.25,range:[0,8],bpm:106,samples:3}));
    const child=spawn(process.execPath,["scripts/render-motion.mjs",file,folder],{env:{...process.env,DIRECTOR_URL:base},stdio:"inherit"});
    assert.equal(await new Promise(resolve=>child.once("close",resolve)),0);
    const report=JSON.parse(await readFile(folder+"/report.json","utf8"));
    assert.deepEqual([report.fps,report.frames,report.bpm,report.samples,report.media.frames],[24,96,106,3,8]);
    assert.equal(report.execution.baseline,undefined);
  }catch(e){console.error(log.slice(-500));await capture("error");throw e;}
}finally{await browser?.close();server.kill();}
