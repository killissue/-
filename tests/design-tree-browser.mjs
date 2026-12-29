import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";


await mkdir("work",{recursive:true});
const fixture=await mkdtemp(resolve("work/sketch-workspace-"));
await mkdir(resolve(fixture,"deliverables"));
const port=process.env.DIRECTOR_SKETCH_WORKSPACE_PORT??"18975";
const base="http://127.0.0.1:"+port;
async function call(action,args){
 const token=(await readFile(resolve(fixture,"data/control-token"),"utf8")).trim();
 const r=await fetch(base+"/actions",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({action,args})});
 const obj=await r.json();assert.ok(obj.ok,obj.error);return obj.data
}
const service=spawn(process.env.DIRECTOR_TEST_BUN??resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{
  env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},
  stdio:["ignore","pipe","pipe"],
});
const stopped=new Promise(done=>service.on("close",done));
let logs="",browser;
service.stdout.on("data",chunk=>{logs+=chunk;});
service.stderr.on("data",chunk=>{logs+=chunk;});
try {
  for(let attempt=0;attempt<60;attempt++){
    const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(600)}).then(r=>r.json()).catch(()=>null);
    if(health?.pid===service.pid)break;
    if(attempt===59||service.exitCode!==null)throw Error(logs||"测试服务未启动");
    await delay(180);
  }
  const {id:project_id}=await call("createProject",{name:"轨道与圆 · 画布验证",goal:"验收画布切换",script:""});
 // Supply a seven-layer title paper, or run against a synthetic fixture.
 const doc=process.argv[2]?JSON.parse(await readFile(process.argv[2],"utf8")).sketch:{
  title:"双圆排版测试",anchor:null,aspect:"wide",fps:30,frames:150,
  keyframes:[{id:"k0",frame:0,background:"#263B52",note:"",lockBackground:false,
   shapes:["ellipse","ellipse","text","text","text","line","text"].map((kind,i)=>({
    id:"layer"+i,name:"layer"+i,kind,x:i<2?60+i*10:10,y:i*10,w:25,h:10,fill:"#F5EAD2",stroke:"#151C2D",
    text:kind==="text"?"文字 "+i:"",opacity:100,rotation:0,border:false,shadow:false,note:"",
    locks:{color:false,position:false,order:false}
   }))}]
 };
 const shapes=doc.keyframes[0].shapes;
 await call("applyDesignSpace",{project_id,expected_revision:0,operation:{kind:"sketch",sketch_id:"pilot",sketch:doc}});
 browser=await chromium.launch({...(process.env.DIRECTOR_TEST_BROWSER?{executablePath:process.env.DIRECTOR_TEST_BROWSER}:{channel:"msedge"})});
 const p=await browser.newPage({viewport:{width:1500,height:960}});p.setDefaultTimeout(12000);
 p.on("pageerror",e=>console.log("error",e.message));
 await p.goto(base+"/?module=design&designView=sketch&project="+project_id);
 const button=name=>p.getByRole("button",{name,exact:true}).filter({visible:true}).first();
 const layer=p.locator('svg[aria-label="关键帧画布"]');
 await layer.waitFor();
 let n=0;const click=async name=>{await button(name).click();n++};
 const loop=p.locator("dialog.design-loop");
 const update=(i,set)=>({op:"update",id:shapes[i].id,set});
 const batch=async ops=>{
  await loop.getByLabel("批量操作 JSON").fill(JSON.stringify(ops));await click("预览整批");
  if(await button("应用整批").isDisabled())throw Error(await loop.getByRole("status").innerText());
  await click("应用整批");await loop.getByText(/已应用 · 回读一致/).waitFor();
 };
 const panel=p.getByRole("complementary",{name:"批量属性"});
 await click("属性");
 const shapesOnScreen=layer.locator("g[data-shape]");
 await shapesOnScreen.nth(0).click();
 await shapesOnScreen.nth(1).click({modifiers:["Shift"]});
 await panel.getByText("属性 · 2 层").waitFor();
 await panel.getByLabel("批量透明度 %").fill("55");
 await panel.getByLabel("批量透明度 %").press("Enter");
 await click("应用修改");
 await click("关闭");
 await click("设计精修");await click("方案对比");
 async function saveVersion(name,revision){
  await loop.getByPlaceholder("方案名称").fill(name);
  await click("保存项目版本");
  await loop.getByText("项目版本 r"+revision+" 已保存并回读",{exact:true}).waitFor();
 }
 await saveVersion("雾化",2);
 await click("图层与批量");
 await batch([update(0,{fill:"#00FFFF"})]);
 await click("方案对比");await saveVersion("青色",3);
 const row=id=>loop.locator(".tree-rows label").filter({hasText:new RegExp("r"+id+" ·")}).locator("input");
 await row(2).check();await row(3).check();
 await click("从 r2 分支");
 await click("图层与批量");await batch([update(0,{fill:"#DDFF00"})]);
 await click("方案对比");await saveVersion("黄色",4);
 const revisions=(await call("listDesignRevisions",{project_id})).revisions;
 assert.deepEqual(revisions.map(r=>r.branch?.parent),[2,2,1,undefined]);
 const read=async design_revision=>(await call("getDesignPaperRevision",{project_id,sketch_id:"pilot",design_revision})).sketch.keyframes[0].shapes;
 assert.deepEqual((await read(2)).slice(0,2).map(s=>s.opacity),[55,55]);
 assert.equal((await read(3))[0].fill,"#00FFFF");
 assert.equal((await read(4))[0].fill,"#DDFF00");
 await p.reload();await click("设计精修");await click("方案对比");
 await row(3).check();await row(4).check();
 await button("从 r4 分支").waitFor();
 await loop.screenshot({path:resolve(fixture,"tree.png")});
 await click("关闭精修");
 await shapesOnScreen.nth(0).click();
 await click("设计精修");await click("方案对比");await row(3).check();
 await click("恢复所选层");
 await saveVersion("局部恢复",5);
 assert.deepEqual(await read(5),[(await read(3))[0],...(await read(4)).slice(1)]);
 await click("关闭精修");
 await shapesOnScreen.nth(0).focus();await p.keyboard.press("Control+a");
 await p.keyboard.press("F2");
 await panel.getByText("属性 · 7 层").waitFor();
 await p.setViewportSize({width:1024,height:576});
 await p.screenshot({path:resolve(fixture,"panel.png")});
 console.log("PASS",fixture);
}finally{await browser?.close();service.kill();await stopped}
