import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir,readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { testDir } from "../scripts/lib/test-work.mjs";
import { runFfmpeg } from "../scripts/lib/video-output.mjs";

const fixture=testDir("live-preview");
const port=18779,base="http://127.0.0.1:"+port;
const dir=resolve(fixture,"deliverables");
await mkdir(dir);
const bun=process.env.DIRECTOR_BUN||resolve("node_modules/bun/bin/bun.exe");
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
  const {id:project_id}=await call("createProject",{name:"局部试演验收",script:"",goal:""});
  await call("upsertScene",{project_id,title:"单镜头",slug:"original",dur_frames:60,intent:"复查画面"});
  const {id:run_id}=await call("createRun",{project_id});
  const exe=process.env.DIRECTOR_DEBUG_BROWSER;
  browser=await chromium.launch({headless:true,...(exe?{executablePath:exe}:{channel:"msedge"})});
  const page=await browser.newPage({viewport:{width:1400,height:1000}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("response",r=>{if(!r.ok()&&r.url().includes("/api/")) console.log(r.url(),r.status());});
  page.setDefaultTimeout(45000);
  const button=name=>page.getByRole("button",{name,exact:true});
  const input=(name)=>page.getByLabel(name,{exact:true});
  const a=input("试演基准"),b=input("试演当前");
  const png=el=>el.evaluate(canvas=>canvas.toDataURL());
  const set=async (name,value)=>input(name).evaluate((el,n)=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,n);
    el.dispatchEvent(new Event("input",{bubbles:true}));
  },value);
  const goto=async()=>{
    await page.goto(base+"/?module=runs&run="+run_id,{waitUntil:"domcontentloaded"});
    await button("局部试演").click();
  };
  try {
    await goto();
    await page.locator("canvas[data-frame='74']").first().waitFor();
    const original=await png(a);
    assert.equal(await png(b),original);
    await set("断裂伸长",80);
    const changed=await png(b);
    assert.notEqual(changed,original);
    assert.equal(await png(a),original);
    assert.equal(await a.getAttribute("data-draws"),"1");
    if(process.env.DIRECTOR_LIVE_SHOT) await page.screenshot({path:process.env.DIRECTOR_LIVE_SHOT});
    await button("恢复基准").click();
    assert.equal(await png(b),original);
    await input("试验参数").selectOption("threshold");
    await button("生成候选").click();
    await button("断裂伸长 76").click();
    await set("断裂伸长",80);
    assert.equal(await input("起帧").count(),1);
    assert.equal(await input("末帧").count(),1);
    // Two full passes at the maximum supported span, without timing-sensitive playback.
    await input("起帧").fill("40");
    await input("末帧").fill("111");
    await button("应用区间").click();
    const pass=async()=>{
      for(let t=40;t<=111;t++) await set("试演帧",t);
      assert.equal(await a.getAttribute("data-frame"),"111");
      assert.equal(await b.getAttribute("data-frame"),"111");
      return Promise.all([a,b].map(async c=>Number(await c.getAttribute("data-draws"))));
    };
    const first=await pass();
    assert.equal(first[0],72);
    assert.ok(first[1]>=72);
    assert.deepEqual(await pass(),first);
    await input("起帧").fill("68");
    await input("末帧").fill("81");
    await button("应用区间").click();
    await button("半速").click();
    await button("循环播放").click();
    await page.waitForFunction(()=>Number(document.querySelector(".lp-pair canvas").dataset.frame)!==74);
    await button("暂停循环").click();
    assert.equal(await a.getAttribute("data-frame"),await b.getAttribute("data-frame"));
    await set("试演帧",74);
    assert.equal(await png(b),changed);
    assert.ok(Number(await b.getAttribute("data-hits"))>0);
    await button("另存试演").click();
    await page.getByText(/已另存试演 v1/).waitFor();
    await button("关闭试演").click();
    await page.setViewportSize({width:390,height:844});
    await goto();
    await page.getByText("已恢复试演 v1").waitFor();
    assert.equal(await png(b),changed);
    assert.equal(await input("起帧").inputValue(),"68");
    assert.ok(await page.locator(".lp-dialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const downloaded=page.waitForEvent("download");
    await button("导出源码与参数").click();
    const receipt=JSON.parse(await readFile(await (await downloaded).path(),"utf8"));
    assert.equal(receipt.values.threshold,80);
    assert.ok(receipt.source.includes("function create"));
    const response=await page.request.post(base+"/api/live-preview",{data:{
      action:"save",scene:"fiber",run_id,expected:1,receipt:{...receipt,values:{...receipt.values,threshold:124}}
    }});
    assert.equal(response.status(),200);
    await button("载入新试演").waitFor();
    assert.equal(await png(b),changed);
    await button("载入新试演").click();
    assert.equal(await png(b),original);
    await button("关闭试演").click();
    assert.equal((await call("listRuns",{run_id})).runs[0].batches.length,0);
    await call("claimRun",{id:run_id,claimed_by:"local"});
    await call("startRun",{id:run_id});
    for(const color of ["navy","orange"]) {
      const name=color+".mp4";
      await runFfmpeg(["-v","error","-f","lavfi","-i","color=c="+color+":s=160x90:r=30:d=2","-c:v","libx264",resolve(dir,name)]);
      await call("addRunBatch",{run_id,full_timeline:true,outputs:[{label:color,ref:"deliverables/"+name}]});
    }
    await goto();
    await page.getByRole("button",{name:/锁定并对照/}).click();
    await page.waitForFunction(()=>[...document.querySelectorAll(".lp-pair canvas")].filter(c=>c.width===512).length===2);
    assert.notEqual(await png(input("基准取帧")),await png(input("当前取帧")));
    await page.keyboard.press("Escape");
    await page.locator(".lp-dialog").waitFor({state:"detached"});
    assert.deepEqual(errors,[]);
    console.log("PASS: real slider, cached A/B, exact restore, loop, version, mobile, source and MP4");
  } catch(error) {
    console.error(log,errors,await page.locator("body").innerText().then(s=>s.slice(-900)));
    if(process.env.DIRECTOR_LIVE_SHOT) await page.screenshot({path:process.env.DIRECTOR_LIVE_SHOT+".failure.png"});
    throw error;
  }
} finally {await browser?.close();server.kill();}
