// Run with bun tests/model-library-browser.mjs; optional DIRECTOR_MODEL_BROWSER and DIRECTOR_MODEL_PROOF.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdir,mkdtemp,writeFile,rm} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {sampleBoxGlb} from "./helpers/model-glb.ts";
import {directorCall} from "../scripts/lib/director-api.mjs";

const root=process.cwd();
await mkdir(resolve(root,"work"),{recursive:true});
const dir=await mkdtemp(resolve(root,"work/model-library-"));
const library=resolve(dir,"library"),assets=resolve(library,"guides/design-assets");
await mkdir(assets,{recursive:true});
await writeFile(resolve(assets,"catalog.json"),'{"resources":[]}');
const port=process.env.DIRECTOR_MODEL_PORT??"18886",base="http://127.0.0.1:"+port;
const service=spawn(process.execPath,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(dir,"data"),DIRECTOR_LIBRARY_DIR:library,DIRECTOR_DELIVERABLES_DIR:resolve(dir,"deliverables")},stdio:["ignore","pipe","pipe"]});
let logs="",browser,passed=false;
service.stdout.on("data",x=>logs+=x);service.stderr.on("data",x=>logs+=x);
const call=(name,args={})=>directorCall(name,args,base);
try{
  for(let i=0;i<100;i++){
    const h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);
    if(h?.pid===service.pid)break;
    if(i===99||service.exitCode!==null)throw Error(logs||"启动失败");
    await delay(100);
  }
  const glb=sampleBoxGlb();
  const model=await call("saveDesignResource",{catalog:"design-assets",id:"fixture-box",expected:null,entry:{kind:"model",title:"蓝绿色模型试样",summary:"真实闭合三维样例；可旋转检查侧面。",keywords:["立体","蓝绿","箱体"]},files:[{role:"file",name:"box.glb",data_base64:glb.toString("base64")}]});
  const download=await fetch(base+model.entry.files[0].ref);
  assert.ok(download.ok);assert.deepEqual(Buffer.from(await download.arrayBuffer()),glb);
  browser=await chromium.launch({executablePath:process.env.DIRECTOR_MODEL_BROWSER||undefined,headless:true,args:["--no-sandbox","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"]});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  // Human project creation must not spend a catalogue scan on unused AI hints.
  async function createFromUI(goal,reverse=false){
    await page.goto(base+"/?module=projects");
    await page.getByRole("button",{name:"＋ 新建项目",exact:true}).click();
    if(reverse)await page.getByRole("radio",{name:"视频逆向工程"}).check();
    await page.getByLabel(reverse?"新项目分析目标":"新项目创作目标",{exact:true}).fill(goal);
    const response=page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/actions")&&r.request().postDataJSON().action==="createProject");
    await page.getByRole("button",{name:reverse?"创建并进入逆向工程":"创建项目",exact:true}).click();
    const reply=await response,request=reply.request().postDataJSON();
    assert.equal(request.args.keyword_hints,false);
    const data=(await reply.json()).data;
    assert.ok(data.id);assert.equal(data.candidate_keywords,undefined);
    const projects=(await call("listProjects")).projects;
    assert.equal(projects.find(p=>p.id===data.id)?.name,goal);
  }
  await createFromUI("模型复用验证");
  await createFromUI("逆向入口验证",true);
  await page.goto(base+"/?module=capabilities&resource=design");
  await page.getByRole("button",{name:"三维模型库",exact:true}).click();
  const card=page.locator(".motion-resource-card").filter({hasText:"蓝绿色模型试样"});
  await card.locator("summary").click();
  await card.getByRole("button",{name:"旋转查看模型"}).click();
  await card.getByText("拖动旋转 · 滚轮缩放 · 原模型未修改").waitFor({timeout:20000});
  const canvas=card.locator("canvas");
  const first=await canvas.screenshot();
  const box=await canvas.boundingBox();assert.ok(box);
  await page.mouse.move(box.x+box.width*.4,box.y+box.height*.5);await page.mouse.down();await page.mouse.move(box.x+box.width*.53,box.y+box.height*.58,{steps:8});await page.mouse.up();
  await delay(200);
  const second=await canvas.screenshot();assert.notDeepEqual(first,second);
  await page.getByRole("button",{name:"收藏 蓝绿色模型试样",exact:true}).click();
  await page.getByRole("button",{name:"收藏 蓝绿色模型试样",exact:true}).and(page.locator('[aria-pressed="true"]')).waitFor();
  if(process.env.DIRECTOR_MODEL_PROOF)await page.screenshot({path:process.env.DIRECTOR_MODEL_PROOF});
  await card.getByRole("button",{name:"关闭三维预览"}).click();await canvas.waitFor({state:"detached"});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);
  console.log("PASS: normal/reverse UI entry, native GLB bytes, on-demand WebGL, real rotation, favorite, detach, mobile width");
  passed=true;
}finally{
  await browser?.close();if(service.exitCode===null){const done=new Promise(r=>service.once("exit",r));service.kill();await done;}
  if(passed)await rm(dir,{recursive:true,force:true});else console.error(logs,dir);
}
