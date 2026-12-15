import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const root=process.cwd();
await mkdir(resolve(root,"work"),{recursive:true});
const folder=await mkdtemp(resolve(root,"work/joint-loop-e2e-"));
const port=Number(process.env.DIRECTOR_TEST_JOINT_PORT??18802),base=`http://127.0.0.1:${port}`;
const bun=process.env.DIRECTOR_BUN??(process.platform==="win32"?resolve(root,"node_modules/bun/bin/bun.exe"):"bun");
const path="/api/debug-joint-loop";
const service=spawn(bun,["runtime/server.ts"],{cwd:root,env:{...process.env,DIRECTOR_PORT:String(port),
  DIRECTOR_DATA_DIR:resolve(folder,"db"),DIRECTOR_DELIVERABLES_DIR:resolve(folder,"deliverables")},stdio:["ignore","pipe","pipe"]});
let logs="";
service.stdout.on("data",x=>{logs+=x});service.stderr.on("data",x=>{logs+=x});
service.on("error",error=>{logs+=error.message});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(fn,label)=>{
 for(let i=0;i<160;i++){
  const value=await fn().catch(()=>null);
  if(value)return value;
  if(service.exitCode!==null)break;
  await sleep(200);
 }
 throw new Error(`${label}: ${logs}`);
};
const post=async(p,body,expected=true)=>{
 const r=await fetch(base+p,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
 const v=await r.json();assert.equal(v.ok,expected,JSON.stringify(v));return v.data??v.error;
};
const call=(action,args)=>post("/actions",{action,args});
let browser;
try{
 await wait(async()=>{
  const h=await (await fetch(base+"/api/health")).json();
  return h.database===resolve(folder,"db/app.db");
 },"isolated service");
 const {id:project}=await call("createProject",{name:"关节试验隔离验收",goal:"不改手腕和项目",script:""});
 const create=async(title)=>(await call("createRun",{ scene_skip_reason: "仅测试执行单流程，无需制作画面",project_id:project,title})).id;
 const mode=async(run_id)=>(await call("getRunMode",{run_id})).record.mode;
 const prod=await create("工作模式验证");
 assert.equal(await mode(prod),"production");
 await call("updatePreferences",{patch:{default_run_intent:"pretrain"}});
 const debug=await create("自动关节复测");
 assert.equal(await mode(debug),"debug");
 await post(path,{action:"start",run_id:prod,baseline:"fault"},false);
 const start=(baseline)=>post(path,{action:"start",run_id:debug,baseline});
 const result=id=>wait(async()=>{
  const r=(await (await fetch(base+path+`?run=${debug}&id=${id}`)).json()).data;
  return r?.state==="finished"?r:null;
 },"round report");
 const initial=await call("listRuns",{run_id:debug});
 const fault=await start("fault");
 await post(path,{action:"start",run_id:debug,baseline:"nominal"},false);
 const a=await result(fault.id);
 assert.equal(a.stop,"goal",JSON.stringify(a));assert.equal(a.rounds.length,4);assert.equal(a.bestRound,3);
 for(const [i,x] of a.rounds.entries()){
  if(i)assert.ok(x.metrics.missed<a.rounds[i-1].metrics.missed);
  assert.equal(x.metrics.contactDrift,0);assert.equal(x.metrics.outsideReference,0);assert.equal(x.metrics.poseChanged,0);
  const grab=await fetch(base+path+`?run=${debug}&id=${fault.id}&image=${x.image}`);
  assert.equal(grab.headers.get("content-type"),"image/png");assert.ok((await grab.arrayBuffer()).byteLength>1000);
 }
 const b=await result((await start("nominal")).id);
 assert.equal(b.stop,"goal");assert.equal(b.rounds.length,1);
 const cancelled=await start("fault");
 await post(path,{action:"stop",run_id:debug,id:cancelled.id});
 assert.equal((await result(cancelled.id)).stop,"stopped");
 assert.deepEqual(await call("listRuns",{run_id:debug}),initial);
 const history=(await (await fetch(base+path+`?run=${debug}&history`)).json()).data;
 assert.equal(history.length,3);
 const switched=await start("fault");
 await call("switchRunMode",{run_id:debug,mode:"production",checkpoint_id:null,reason:"verify mode guard",by:"user"});
 assert.equal((await result(switched.id)).stop,"mode-changed");
 if(process.env.DIRECTOR_JOINT_UI==="1"){
  const executablePath=process.env.DIRECTOR_DEBUG_BROWSER||process.env.CHROMIUM_PATH;
  browser=await chromium.launch(executablePath?{executablePath}:{channel:"msedge"});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const openControls=async()=>{
    await page.goto(base+`/?module=runs&run=${debug}`);
    const trigger=page.getByRole("button",{name:"执行控制",exact:true});
    try {await trigger.waitFor({timeout:3000});}
    catch {
      const folded=page.getByText("审片与批注（尚未交付媒体）",{exact:true});
      await folded.click({timeout:4000});
    }
    await trigger.click({timeout:6000});
    await page.getByRole("dialog",{name:"执行控制"}).waitFor();
    await page.getByText(/最新检查点|执行模式：/).first().waitFor();
  };
  await openControls();
  assert.equal(await page.getByText("自动复测 · 小人关节",{exact:true}).count(),0);
  await call("switchRunMode",{run_id:debug,mode:"debug",checkpoint_id:null,reason:"verify debug-only UI",by:"user"});
  await openControls();
  await page.getByText("自动复测 · 小人关节",{exact:true}).click({timeout:10000});
  const button=page.getByRole("button",{name:"开始复测",exact:true});
  assert.ok((await button.boundingBox()).height>=44);
  await button.click();
  await page.getByText("达到检查标准 · 最佳：第 3 轮",{exact:true}).waitFor({timeout:14000});
  await page.getByRole("img",{name:"相同时间点的最佳候选"}).waitFor();
 }
 console.log(JSON.stringify({checks:"production reject; lock; fault converged; nominal early stop; manual stop; mode change; no writes to run",
  sample:a.rounds.map(r=>[r.width,r.metrics.missed,r.metrics.samples,r.elapsedMs]),browser:a.browser,ui:process.env.DIRECTOR_JOINT_UI==="1"}));
 if(process.env.DIRECTOR_JOINT_EVIDENCE){
  const dst=resolve(process.env.DIRECTOR_JOINT_EVIDENCE);
  await mkdir(dst,{recursive:true});
  const {copyFile,writeFile}=await import("node:fs/promises");
  for(const round of a.rounds)await copyFile(resolve(folder,"db/debug-joint-loop",String(debug),a.id,round.image),resolve(dst,round.image));
  await writeFile(resolve(dst,"report.json"),JSON.stringify(a,null,2));
 }
}finally{
 await browser?.close();
 if(service.exitCode===null&&service.pid!==undefined){service.kill();await once(service,"exit");}
 await rm(folder,{recursive:true,force:true,maxRetries:4,retryDelay:150});
}
