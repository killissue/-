// Isolated browser check for the collaboration plan. Run after npm run build.
import {spawn} from "node:child_process";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {testDir} from "../scripts/lib/test-work.mjs";
const root=resolve(import.meta.dirname,"..");
const work=testDir("collaboration-browser");
const port=process.env.DIRECTOR_TEST_PORT??"18791";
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
  const {id}=await call("createProject",{name:"界面回归 · 热铁",goal:"铁料受力",script:""});
  const executablePath=process.env.DIRECTOR_DEBUG_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath}:{channel:"msedge"});
  const page=await browser.newPage({viewport:{width:1500,height:1024}});
  page.setDefaultTimeout(7500);
  const issues=[];
  page.on("pageerror",e=>issues.push(e.message));
  await page.goto(base+"/?module=projects&project="+id);
  await page.getByRole("link",{name:"协作甘特图"}).click();
  const board=page.getByRole("region",{name:"项目协作甘特图"});
  const click=name=>board.getByRole("button",{name,exact:true}).click();
  const node=k=>board.locator('[data-id="'+k+'"]');
  await board.getByText("建议计划 · 未启动").waitFor();
  assert.equal(await node('idea-a').count(),1);
  await node("idea-a").click();
  await click("手动填写");
  await board.getByLabel("节点成果").fill("已经交付的 A");
  await click("交稿");
  await board.getByText("已保存本节点成果").waitFor();
  await node("direction").click();
  await board.getByRole("switch",{name:"独立构思 B"}).uncheck();
  await click("应用设置");
  await board.getByText("设置已保存").waitFor();
  await board.locator(".cg-context summary").click();
  await board.locator("pre").getByText(/已经交付的 A/).waitFor();
  assert(!(await board.locator("pre").innerText()).includes("idea-b"));
  await click("＋ 新增分支");
  await board.getByLabel("分支名称").fill("试验光影");
  await click("添加分支");
  await board.locator("h3").getByText("试验光影").waitFor();
  await page.reload();
  await board.getByRole("button",{name:/试验光影/}).waitFor();
  assert.equal(await board.getByRole("switch",{name:"独立构思 B"}).isChecked(),false);
  await page.setViewportSize({width:390,height:844});
  await click("放大甘特图");
  await click("显示全图");
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await node("direction").click();
  await click("手动填写");
  await board.getByLabel("节点成果").fill("锤头抬起后，留下压痕。");
  await click("交稿");
  await board.getByText("已保存本节点成果").waitFor();
  await click("采用为项目意图");
  await board.getByText("已更新项目创作意图。旧执行单不变。").waitFor();
  assert.equal((await call("getProjectImagination",{project_id:id})).state.intent,"锤头抬起后，留下压痕。");
  assert.deepEqual(issues,[]);
  console.log("PASS desktop + 390px, branch selection, submission, refresh, zoom, project adoption");
}finally{await browser?.close();server.kill();}
