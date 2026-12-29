import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";


await mkdir("work",{recursive:true});
const fixture=await mkdtemp(resolve("work/sketch-workspace-"));
await mkdir(resolve(fixture,"deliverables"));
const port=process.env.DIRECTOR_SKETCH_WORKSPACE_PORT??"18978";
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
 const room=p.locator("dialog.board-room");
 const cards=room.locator(".board-card"),boxes=room.getByRole("checkbox");
 const action=name=>room.getByRole("button",{name,exact:true}).click();
 await p.setViewportSize({width:1024,height:576});
 await click("画板");
 await boxes.nth(0).check();await boxes.nth(1).check();await action("嵌套编组");
 await boxes.nth(2).check();await action("嵌套编组");
 await action("返回编辑");
 const first=layer.locator("g[data-shape]").first();
 await first.focus();await p.keyboard.press("ArrowRight");
 await click("画板");
 await action("联动画板");assert.equal(await cards.count(),2);
 const rect=()=>cards.first().boundingBox();
 const start=await rect();
 await p.mouse.move(start.x+20,start.y+30);await p.mouse.down();
 await p.mouse.move(start.x+45,start.y+80,{steps:5});await p.mouse.up();
 assert.ok(Math.abs((await rect()).y-start.y-50)<1);
 await action("撤销");assert.ok(Math.abs((await rect()).y-start.y)<1);
 await action("重做");assert.ok(Math.abs((await rect()).y-start.y-50)<1);
 await action(doc.title);
 await boxes.first().check();await action("创建实例");
 assert.equal(await boxes.count(),8);
 await p.screenshot({path:resolve(fixture,"boards.png")});
 await action("返回编辑");
 await click("设计精修");await batch([update(0,{fill:"#228899"})]);await click("关闭精修");
 const response=p.waitForResponse(r=>r.request().postData()?.includes("applyDesignSpace")??false);
 await click("保存草图");await response;
 const saved=(await call("getDesignPaperRevision",{project_id,sketch_id:"pilot",design_revision:2})).sketch;
 assert.equal(saved.keyframes[0].shapes[0].groups.length,2);
 assert.deepEqual(saved.keyframes[0].shapes.slice(0,4).map(s=>s.x),[61,71,11,10]);
 assert.equal(saved.keyframes[0].shapes[7].fill.toLowerCase(),"#228899");
 const sibling=saved.workspace.others[0];
 assert.ok(sibling.y>0);assert.equal(sibling.paper.keyframes[0].shapes[0].fill.toLowerCase(),"#228899");
 await p.reload();await layer.waitFor();await click("画板");
 assert.equal(await cards.count(),2);
 const plane=room.locator(".board-plane");
 const r=await plane.boundingBox(),old=await rect();
 await p.mouse.move(r.x+5,r.y+5);await p.mouse.down();await p.mouse.move(r.x+25,r.y+5);await p.mouse.up();
 assert.ok(Math.abs((await rect()).x-old.x-20)<1);
 await p.mouse.wheel(0,-150);await delay(200);assert.ok((await rect()).width>old.width);
 await action("新建画板");assert.equal(await boxes.count(),0);
 await action("独立副本");assert.equal(await cards.count(),4);
 await action("移除当前画板");assert.equal(await cards.count(),3);
 await action("撤销");assert.equal(await cards.count(),4);
 console.log("PASS",fixture);
}finally{await browser?.close();service.kill();await stopped}
