import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";


await mkdir("work",{recursive:true});
const fixture=await mkdtemp(resolve("work/sketch-workspace-"));
await mkdir(resolve(fixture,"deliverables"));
const port=process.env.DIRECTOR_SKETCH_WORKSPACE_PORT??"18973";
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
 const start=performance.now(),times=[];
 function mark(step){times.push([step,n,Math.round(performance.now()-start)])}
 const update=(i,set)=>({op:"update",id:shapes[i].id,set});
 const batch=async ops=>{
  await loop.getByLabel("批量操作 JSON").fill(JSON.stringify(ops));await click("预览整批");
  if(await button("应用整批").isDisabled())throw Error(await loop.getByRole("status").innerText());
  await click("应用整批");await loop.getByText(/已应用 · 回读一致/).waitFor();
 };
 const version=async(name,idea,feedback)=>{
  await click("方案对比");
  await loop.getByPlaceholder("目的 / 受众 / 参考").fill("科普片头 · 大众观众 · 原稿双圆与观测视角");
  await loop.getByPlaceholder("方案名称").fill(name);await loop.getByPlaceholder("构思与取舍").fill(idea);
  await loop.getByPlaceholder("反馈与精修").fill(feedback);await click("保存本机版本");
  await click("图层与批量")
 };
 const out=async name=>{
  const d=p.waitForEvent("download");await click("导出核对");
  const file=resolve(fixture,name+".forma-sketch.json");await(await d).saveAs(file);
  return JSON.parse(await readFile(file,"utf8")).sketch;
 };
 await click("设计精修");
 await batch([update(2,{x:9,font:"Microsoft YaHei",fontWeight:700,fontSize:62,letterSpacing:1}),update(3,{x:9,fontSize:32,letterSpacing:5}),update(4,{x:9}),update(5,{x:9}),update(6,{x:9})]);
 await version("A","双圆交叠，强化标题，图形保持抽象","统一左边线");mark("A");
 const A=await out("A");
 const Bops=[update(0,{x:61,y:27,w:26,h:46,fill:"#F5EAD2"}),update(1,{x:68,y:39,w:12,h:21.33,fill:"#EB5F48"}),
 {op:"create",id:"eye",z:0,set:{name:"观测之眼",x:51,y:25,w:46,h:50,fill:"#56BBA6",vector:{points:[[0,50],[50,0],[100,50],[50,100]],closed:true,smooth:false,width:0}}},
 {op:"create",id:"glint",set:{kind:"ellipse",name:"高光",x:74,y:41,w:3,h:5.33,fill:"#FFFFFF"}}];
 await batch(Bops);await version("B","用菱形眼廓和瞳孔直指观测，牺牲抽象留白","检查眼部对比");mark("B");
 const B=await out("B");assert.equal(B.keyframes[0].shapes.length,9);
 await batch([update(3,{text:"观测如何塑造文明",letterSpacing:1})]);mark("local");
 const C=await out("C");assert.equal(C.keyframes[0].shapes.filter((s,i)=>JSON.stringify(s)!==JSON.stringify(B.keyframes[0].shapes[i])).length,1);
 await click("撤销上一步");assert.deepEqual(await out("undo"),B);
 await click("方案对比");await loop.locator(".loop-grid").screenshot({path:resolve(fixture,"compare.png")});
 mark("before");await click("回退到 A");mark("rollback");assert.deepEqual(await out("rollback"),A);mark("verified");
 await click("关闭精修");await click("保存草图");await p.getByText("草图已保存",{exact:true}).first().waitFor();
 const saved=(await call("getDesignSpace",{project_id})).state.sketches[0].sketch;assert.deepEqual(saved,A);
 const pixels=async()=>{await p.evaluate(()=>document.fonts.ready);return Buffer.from(await layer.evaluate(async svg=>{
 const copy=svg.cloneNode(true);
 copy.setAttribute("width","1920");copy.setAttribute("height","1080");
 copy.style.fontFamily=getComputedStyle(svg).fontFamily;
 const im=new Image();im.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(new XMLSerializer().serializeToString(copy));
 await im.decode();const c=document.createElement("canvas");c.width=1920;c.height=1080;c.getContext("2d").drawImage(im,0,0);
 return c.toDataURL().split(",")[1];
 }),"base64")};
 const before=await pixels();
 await writeFile(resolve(fixture,"before.png"),before);
 await p.getByLabel("选择稿纸设计数据文件").setInputFiles(resolve(fixture,"rollback.forma-sketch.json"));
 await p.waitForFunction(()=>document.querySelector(".sketch-switcher select").selectedOptions[0].textContent.includes("未保存"));
 const after=await pixels();
 await writeFile(resolve(fixture,"after.png"),after);
 assert.ok(before.equals(after));console.log("same render",before.equals(after));
 await click("设计精修");
 await batch(Bops);
 await click("关闭精修");
 const vectorPixels=await pixels();
 await p.getByLabel("选择稿纸设计数据文件").setInputFiles(resolve(fixture,"B.forma-sketch.json"));
 await p.waitForFunction(()=>document.querySelectorAll(".sketch-paper-actions").length&&document.querySelector(".sketch-switcher select").options.length===3);
 assert.ok(vectorPixels.equals(await pixels()));
 console.log("vector render identical");
 await click("设计精修");
 await loop.locator('input[type=file]').setInputFiles({name:"preview.png",mimeType:"image/png",buffer:before});
 await loop.getByText("应用后预览",{exact:true}).waitFor();
 const ops=JSON.parse(await loop.getByLabel("批量操作 JSON").inputValue());
 Object.assign(ops[0].set.image,{mask:"ellipse",zoom:1.8,x:25,y:70});
 await batch(ops);
 const masked=await out("image");
 assert.equal(masked.keyframes[0].shapes.at(-1).image.mask,"ellipse");
 await click("关闭精修");
 const originalImage=await pixels();
 assert.ok(!originalImage.equals(vectorPixels));
 await p.getByLabel("选择稿纸设计数据文件").setInputFiles(resolve(fixture,"image.forma-sketch.json"));
 await p.waitForFunction(()=>document.querySelector(".sketch-switcher select").options.length===4);
 assert.ok(originalImage.equals(await pixels()));
 console.log("mask render identical");
 console.log(fixture,times);await writeFile(resolve(fixture,"metrics.json"),JSON.stringify(times));
}finally{await browser?.close();service.kill();await stopped}
