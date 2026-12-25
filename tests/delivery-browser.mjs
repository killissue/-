// Isolated browser check for the delivery plan. Run after npm run build.
import {spawn,execFileSync} from "node:child_process";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {testDir} from "../scripts/lib/test-work.mjs";
const root=resolve(import.meta.dirname,"..");
const work=testDir("delivery-browser");
const port=process.env.DIRECTOR_TEST_PORT??"18963";
const base="http://127.0.0.1:"+port;
const server=spawn(process.platform==="win32"?resolve(root,"node_modules/bun/bin/bun.exe"):"bun",["runtime/server.ts"],{
  cwd:root,env:{...process.env,DIRECTOR_DATA_DIR:work,DIRECTOR_PORT:port},stdio:"ignore",
});
let browser;
try{
  let health;
  for(let i=0;i<80;i++){
    health=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);
    if(health?.pid===server.pid)break;
    await new Promise(ok=>setTimeout(ok,125));
  }
  assert.equal(health?.pid,server.pid);
  const call=async(action,args)=>{
    const r=await (await fetch(base+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})})).json();
    assert(r.ok,r.error);return r.data;
  };
  const {project_id,version_id,brief_revision}=await call("createCreativePathShell",{board:{name:"交付实测",cards:[
    {id:"image",title:"画面计划",body:"灰度对照+彩色揭示",tone:"pale"},
    {id:"sound",title:"声音",body:"结尾留白 2 秒",tone:"sage"}],links:[]}});
  await call("startCreativePathProject",{project_id,expected_version_id:version_id,brief_revision,goal:"色彩变化",script:""});
  await call("upsertScene",{project_id,slug:"color",title:"揭晓",intent:"比较",dur_frames:120});
  const executablePath=process.env.DIRECTOR_DEBUG_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath}:{channel:"msedge"});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(9000);
  const issues=[];page.on("pageerror",e=>issues.push(e.message));
  const noOverflow=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.goto(base+"/?module=overview&project="+project_id);
  await page.locator(".cg-schedule summary").click();
  await page.getByLabel("选择协作排期").selectOption("chapters");
  await page.getByLabel("章节标题").fill("提出问题\n给出答案");
  await page.getByRole("button",{name:"采用排期"}).click();
  await page.locator('[data-id="chapter-2"]').waitFor();
  await noOverflow();
  await page.goto(base+"/?module=plan&project="+project_id);
  await page.locator("#plan-taskpack .delivery-panel summary").click();
  const type=page.getByLabel("画面计划的交接方式");
  assert.equal(await type.inputValue(),"intent");
  assert.equal(await page.getByLabel("声音的交接方式").inputValue(),"required");
  assert.equal(await page.getByLabel("声音的交接方式").isDisabled(),true);
  await type.selectOption("required");
  assert.equal(await type.isEnabled(),true);
  await type.selectOption("intent");
  await type.selectOption("required");
  await noOverflow();
  await page.getByRole("button",{name:"创建制作任务",exact:true}).click();
  await page.getByText(/已创建「.*等待 AI 领取/).waitFor();
  const {runs}=await call("listRuns",{project_id});
  assert.deepEqual(runs[0].checks,["灰度对照+彩色揭示","结尾留白 2 秒"]);
  for(const flags of [[],["--full"]]){
    const info=JSON.parse(execFileSync(process.execPath,["scripts/director.mjs","context","--run",String(runs[0].id),...flags],
      {encoding:"utf8",env:{...process.env,DIRECTOR_URL:base}}));
    assert.deepEqual(info.creative_guidance.required.map(item=>item.check),runs[0].checks);
    assert.ok(info.creative_guidance.required.every(item=>item.origins[0].source==="card"));
    assert.ok(info.creative_guidance.freedom.includes("独立构思"));
  }
  await page.goto(base+"/?module=overview&project="+project_id+"&run="+runs[0].id);
  const panel=page.locator('details[aria-label="交付看板"]');
  await panel.getByText("必验通过 0 / 2").click();
  await panel.getByText("结尾留白 2 秒",{exact:true}).first().waitFor();
  await noOverflow();
  await page.setViewportSize({width:1440,height:960});
  await noOverflow();assert.deepEqual(issues,[]);
  console.log("PASS 390px + 1440px, chapters, classification, creation, frozen requirements and evidence board");
}finally{await browser?.close();server.kill();}
