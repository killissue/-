import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { testDir } from "../scripts/lib/test-work.mjs";

const fixture=testDir("sketch-surface");
const deliverables=resolve(fixture,"deliverables");
const port=process.env.DIRECTOR_SKETCH_SURFACE_PORT??"18867";
const base="http://127.0.0.1:"+port;
await mkdir(deliverables);
const service=spawn(process.env.DIRECTOR_BUN??process.env.DIRECTOR_TEST_BUN??resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{
  windowsHide:true,env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:deliverables},
  stdio:["ignore","pipe","pipe"],
});
const stopped=new Promise(done=>service.on("close",done));
let logs="",browser,page;
service.on("error",e=>{logs+=e.message;});
for(const stream of [service.stdout,service.stderr])stream.setEncoding("utf8").on("data",chunk=>{logs=(logs+chunk).slice(-9000);});
async function post(path,body){
  const reply=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  const result=await reply.json();
  assert.ok(result.ok,body.action+": "+result.error);
  return result.data;
}
const call=(action,args)=>post("/actions",{action,args});
const proof=async (page,name)=>{
  if(process.env.DIRECTOR_SKETCH_SURFACE_PROOF){
    await mkdir(process.env.DIRECTOR_SKETCH_SURFACE_PROOF,{recursive:true});
    await page.screenshot({path:resolve(process.env.DIRECTOR_SKETCH_SURFACE_PROOF,name+".png"),animations:"disabled"});
  }
};
const shape=(id,name,kind,fill,x,y,w,h,text="")=>({
  id,name,kind,fill,x,y,w,h,rotation:0,text,stroke:"#304956",border:false,shadow:false,opacity:100,note:"",
  locks:{position:false,color:false,order:false}
});
const board={title:"质感与形体",anchor:null,aspect:"wide",fps:24,frames:72,keyframes:[{
  id:"zero",frame:0,background:"#eee9de",lockBackground:false,note:"",
  shapes:[
    shape("title","标题","text","#23323a",6,9,55,8,"质感与形体"),
    shape("subtitle","副标题","text","#52636a",6,20,78,4,"FORMA  /  纸纹 · 拉丝 · 哑光 · 亮面"),
    shape("paper","纸纹试片","rect","#cfa671",6,32,19,40),
    shape("plinth","底座","rect","#ded8ca",4,78,92,2),
    shape("caption1","样片名","text","#52636a",6,83,21,5,"01 / 暖色纸纹"),
    shape("caption2","样片名","text","#52636a",27,83,21,5,"02 / 拉丝金属"),
    shape("caption3","样片名","text","#52636a",49,83,21,5,"03 / 亮面陶瓷"),
    shape("caption4","样片名","text","#52636a",71,83,23,5,"04–05 / 哑光与织格"),
  ],
}]};
try {
  for(let attempt=0;;attempt++){
    const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(650)}).then(r=>r.json()).catch(()=>null);
    if(health?.pid===service.pid&&health.pid)break;
    if(attempt>=70||!service.pid||service.exitCode!==null)throw Error(logs||"测试服务未启动");
    await delay(170);
  }
  const {id:project_id}=await call("createProject",{name:"Forma · 材质与基本形体",goal:"验收真实画布操作",script:""});
  const sketch_id="surface-board";
  await call("applyDesignSpace",{project_id,expected_revision:0,operation:{kind:"sketch",sketch_id,sketch:board}});
  const initial=(await call("getDesignSpace",{project_id})).state.sketches.find(s=>s.id===sketch_id);
  await call("upsertScene",{project_id,slug:"surface",title:"质感与形体",dur_frames:72,intent:"验证着色和几何"});
  const {id:run_id}=await call("createRun",{project_id});
  await call("claimRun",{id:run_id,claimed_by:"test"});
  await call("startRun",{id:run_id});

  const exe=process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER;
  browser=await chromium.launch(exe?{executablePath:exe,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
  // A synthetic review still opens the user's normal fullscreen canvas entry without requiring FFmpeg.
  await writeFile(resolve(deliverables,"surface.png"),Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64"));
  await call("addRunBatch",{run_id,note:"测试原始输出",outputs:[{label:"质感与形体",ref:"deliverables/surface.png"}]});
  page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:"reduce"});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(8000);
  const workspace=page.getByRole("region",{name:"设计画布",exact:true});
  const canvas=workspace.getByRole("region",{name:"关键帧草图"});
  const picture=canvas.getByRole("group",{name:"关键帧画布"});
  const button=(name,scope=canvas)=>scope.getByRole("button",{name,exact:true});
  const material=canvas.getByRole("combobox",{name:"质感",exact:true});
  const texture=canvas.getByRole("combobox",{name:"纹理",exact:true});
  const yaw=canvas.getByRole("slider",{name:"朝向",exact:true});
  const opening=async()=>{
    await page.getByRole("button",{name:"设计画布",exact:true}).filter({visible:true}).first().click();
    await picture.waitFor();
  };
  const editNumber=async(name,value)=>{
    const field=canvas.getByRole("spinbutton",{name,exact:true});
    await field.fill(String(value));
    await field.press("Enter");
  };
  const add=async(label,kind,x,y,w,h,fill)=>{
    await button("添加 3D 物体").click();
    await button(label,canvas.getByRole("group",{name:"基础 3D 物体",exact:true})).click();
    const group=picture.locator(`[data-shape]:has([data-sketch-primitive="${kind}"])`).first();
    await group.waitFor();
    assert.equal(await material.count(),1,"selection has one material inspector");
    // Move into a known layout through the same property fields used by the editor.
    await editNumber("宽度",w);
    await editNumber("高度",h);
    await editNumber("横向位置",x);
    await editNumber("纵向位置",y);
    await canvas.getByLabel("元素颜色",{exact:true}).fill(fill);
    return await group.getAttribute("data-shape");
  };
  const stored=async()=>(await call("getDesignSpace",{project_id})).state.sketches.find(s=>s.id===sketch_id);
  const still=async(draft,frame=0)=>(await post("/api/frame-preview",{source:{kind:"sketch",project_id,sketch_id:draft.id,revision:draft.revision},at:{frame}})).stills[0].image;
  const save=async()=>{
    await button("保存草图").click();
    await canvas.getByText("草图已保存",{exact:true}).waitFor();
    return await stored();
  };
  const proofName="Forma-画布材质与3D-电脑端";
  await page.goto(base+"/?module=runs&run="+run_id);
  await opening();
  const paper=picture.locator('[data-shape="paper"]');
  await paper.click();
  assert.equal(await material.inputValue(),"flat","older papers open in flat mode without migration");
  assert.equal(await texture.inputValue(),"none");
  assert.equal(await paper.locator("rect").last().getAttribute("fill"),"#cfa671");
  const oldPixels=await paper.screenshot({animations:"disabled"});
  await material.selectOption("matte");
  await texture.selectOption("paper");
  const newPixels=await paper.screenshot({animations:"disabled"});
  assert.ok(!oldPixels.equals(newPixels),"material and paper grain change actual painted pixels");
  assert.equal(await paper.locator('[data-sketch-surface="matte"][data-sketch-texture="paper"]').count(),1);
  const textureStrength=canvas.getByRole("slider",{name:"纹理强度",exact:true});
  const textured=await paper.screenshot({animations:"disabled"});
  await textureStrength.press("Home");
  const noGrain=await paper.screenshot({animations:"disabled"});
  assert.ok(!textured.equals(noGrain),"the strength control visibly alters texture independently of tint");
  await textureStrength.press("End");
  const roughness=canvas.getByRole("slider",{name:"粗糙度",exact:true});
  const initialRoughness=await paper.screenshot({animations:"disabled"});
  await roughness.press("Home");
  assert.ok(!initialRoughness.equals(await paper.screenshot({animations:"disabled"})),"surface roughness visibly changes highlights");
  await roughness.press("End");

  const boxId=await add("立方体","box",27,33,21,40,"#5283a1");
  const box=picture.locator(`[data-shape="${boxId}"]`);
  await material.selectOption("metal");
  await texture.selectOption("brushed");
  const mesh=box.locator('[data-sketch-primitive="box"]');
  const faces=()=>mesh.locator("path,polygon").evaluateAll(faces=>faces.map(p=>p.getAttribute("d")??p.getAttribute("points")).filter(Boolean));
  const beforeRotation=await faces();
  assert.ok(beforeRotation.length>=2,"a diagonal solid shows multiple projected faces");
  await yaw.press("Home");
  const yawValue=Number(await yaw.inputValue());
  assert.ok(Number.isFinite(yawValue));
  assert.notDeepEqual(await faces(),beforeRotation,"yaw changes projected geometry, not just CSS rotation");
  await button("撤销").click();
  assert.deepEqual(await faces(),beforeRotation);
  await button("重做").click();
  assert.notDeepEqual(await faces(),beforeRotation);
  await button("撤销").click();

  const sphereId=await add("球体","sphere",49,33,20,40,"#b9644d");
  await material.selectOption("gloss");
  const cylinderId=await add("圆柱体","cylinder",71,39,13,34,"#6b897a");
  await material.selectOption("matte");
  const coneId=await add("圆锥体","cone",83,42,11,31,"#a18469");
  await texture.selectOption("grid");
  for(const [kind,id] of [["box",boxId],["sphere",sphereId],["cylinder",cylinderId],["cone",coneId]]){
    assert.equal(await picture.locator(`[data-shape="${id}"] [data-sketch-primitive="${kind}"]`).count(),1);
  }
  await box.click();
  await canvas.getByRole("complementary",{name:"元素与标注",exact:true}).evaluate(el=>{el.scrollTop=0;});
  await proof(page,proofName);
  const v2=await save();
  assert.ok(v2.revision>initial.revision);
  const authored=v2.sketch.keyframes[0].shapes;
  const savedPaper=authored.find(s=>s.id==="paper");
  assert.equal(savedPaper.surface.material,"matte");
  assert.equal(savedPaper.surface.texture,"paper");
  assert.equal(savedPaper.surface.textureStrength,1);
  assert.equal(savedPaper.surface.roughness,1);
  assert.equal(authored.find(s=>s.id===boxId).surface.texture,"brushed");
  assert.equal(authored.find(s=>s.id===boxId).primitive.kind,"box");
  assert.equal(authored.find(s=>s.id===boxId).fill,"#5283a1");
  const v1=await call("getDesignPaperRevision",{project_id,sketch_id,design_revision:initial.revision});
  assert.deepEqual(v1.sketch,initial.sketch,"new save never rewrites pinned old paper");
  assert.equal(v1.sketch.keyframes[0].shapes.find(s=>s.id==="paper").surface,undefined);

  const evidence=await still(v2);
  const svg=Buffer.from(evidence.split(",",2)[1],"base64").toString("utf8");
  assert.match(svg,/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg,/data-sketch-texture="brushed"/);
  assert.match(svg,/data-sketch-primitive="box"/);
  assert.ok(!svg.includes("<foreignObject"),"standalone evidence does not depend on HTML renderer");
  const raster=await page.evaluate(async(url)=>{
    const img=new Image();img.src=url;await img.decode();
    const canvas=document.createElement("canvas");canvas.width=500;canvas.height=281;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    ctx.drawImage(img,0,0,500,281);
    const bg=Array.from(ctx.getImageData(10,90,1,1).data).slice(0,3);
    const region=ctx.getImageData(140,106,80,80).data;
    let altered=0;
    for(let i=0;i<region.length;i+=4)if(region[i+3]===255&&bg.some((v,k)=>Math.abs(v-region[i+k])>12))altered++;
    return {width:img.naturalWidth,height:img.naturalHeight,altered};
  },evidence);
  assert.ok(raster.width>0&&raster.height>0&&raster.altered>500,"the standalone evidence decodes and paints the box");

  await button("添加运动").click();
  const chooser=canvas.getByRole("group",{name:"选择运动元素",exact:true});
  if(await chooser.isVisible())await button("立方体",chooser).click();
  const action=canvas.getByRole("group",{name:"设计动作",exact:true});
  await action.waitFor();
  const boardBounds=await picture.boundingBox();
  await picture.click({position:{x:boardBounds.width*.53,y:boardBounds.height*.38}});
  const movement=canvas.getByRole("slider",{name:"动作播放头",exact:true});
  await movement.waitFor();
  const replay=canvas.locator(`.motion-replay [data-shape="${boxId}"]`);
  await movement.press("Home");
  const from=await replay.getAttribute("transform");
  await movement.press("End");
  assert.notEqual(await replay.getAttribute("transform"),from);
  assert.equal(await replay.locator('[data-sketch-texture="brushed"]').count(),1,"moving primitive keeps original material");
  await button("完成",action).click();
  const v3=await save();
  assert.ok(v3.revision>v2.revision);
  assert.ok(v3.sketch.keyframes.some(f=>f.shapes.some(s=>s.id===boxId&&s.motion&&s.surface.texture==="brushed")));

  await button("预览动画").click();
  const playback=canvas.getByRole("slider",{name:"草图播放进度",exact:true});
  await playback.press("Home");
  const moving=canvas.locator(`.sketch-artboard [data-shape="${boxId}"]`);
  const atStart=await moving.getAttribute("transform");
  await playback.press("End");
  assert.notEqual(await moving.getAttribute("transform"),atStart);
  assert.equal(await moving.locator('[data-sketch-primitive="box"]').count(),1);
  await button("结束预览").click();

  await button("画布设置").click();
  const [download]=await Promise.all([page.waitForEvent("download"),button("存为设计数据").click()]);
  const path=resolve(fixture,"surface.forma-sketch.json");
  await download.saveAs(path);
  const portable=JSON.parse(await readFile(path,"utf8"));
  assert.equal(portable.format,"forma-sketch-paper/v1");
  assert.deepEqual(portable.sketch.keyframes,v3.sketch.keyframes,"portable JSON preserves exact appearance, primitives, and motion");

  await page.reload();
  await opening();
  assert.equal(await picture.locator('[data-sketch-primitive]').count(),4);
  const paperList=workspace.getByRole("combobox",{name:"当前稿纸",exact:true});
  const savedPaperId=await paperList.inputValue();
  await workspace.locator('input[aria-label="选择稿纸设计数据文件"]').setInputFiles(path);
  await paperList.locator("option").filter({hasText:/^未保存 · 质感与形体/}).waitFor({state:"attached"});
  assert.notEqual(await paperList.inputValue(),savedPaperId,"import opens a separate paper");
  assert.equal(await picture.locator('[data-sketch-primitive]').count(),4);
  assert.deepEqual((await stored()).sketch,v3.sketch,"import remains separate until user saves");
  await page.setViewportSize({width:390,height:844});
  assert.ok(await workspace.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"whole workspace fits narrow screen");
  const mobileInsert=button("添加 3D 物体");
  await mobileInsert.click();
  const mobilePalette=canvas.getByRole("group",{name:"基础 3D 物体",exact:true});
  await button("球体",mobilePalette).click({trial:true});
  await page.keyboard.press("Escape");
  await mobilePalette.waitFor({state:"hidden"});
  await workspace.waitFor();
  await picture.locator('[data-sketch-primitive="box"]').click();
  assert.equal(await material.inputValue(),"metal");
  assert.equal(await texture.inputValue(),"brushed");
  await material.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest"}));
  await material.click({trial:true});
  await texture.click({trial:true});
  assert.ok(await material.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1),"material control is reachable at 390 px");
  await proof(page,"Forma-画布材质与3D-窄屏");
  assert.deepEqual(errors,[]);
  console.log("PASS: legacy sheet, pixel-visible surface, 4 primitives and mesh rotation, undo/redo, saved versions, decoded SVG, motion, design JSON, reload and 390px UI");
} catch(error){
  if(page){
    console.error(logs.slice(-2500), (await page.locator("body").innerText().catch(()=>"")).slice(-3500));
    await proof(page,"surface-browser-failure").catch(()=>{});
  }
  throw error;
} finally {
  await browser?.close();
  service.kill();
  await Promise.race([stopped,delay(2000,{},{ref:false})]);
}
