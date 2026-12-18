import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { directorCall } from "../scripts/lib/director-api.mjs";

const port=process.env.DIRECTOR_TEST_PORT || "18774";
const base="http://127.0.0.1:"+port;
const fixture=mkdtempSync(resolve(tmpdir(),"forma-typeset-test-"));
const service=spawn(process.env.DIRECTOR_TEST_BUN||resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{
  env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},
  stdio:["ignore","pipe","pipe"], windowsHide:true,
});
let logs="", browser;
service.on("error",error=>{logs+=String(error);});
for(const stream of [service.stdout,service.stderr])stream.on("data",chunk=>logs+=chunk);
const call=(name,args)=>directorCall(name,args,base);
try{
  for(let i=0;;i++){
    const health=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);
    if(health?.pid===service.pid)break;
    if(i>70||service.exitCode!==null)throw Error(logs||"Could not start test server");
    await delay(150);
  }
  const script="无线电信号还在，只是接收机读不出来了。\n\n拿同一辆遥控车做个实验：固定发射功率和距离，只换接收机。";
  const draft=script.replace("读不出来了","没能把它从噪声里分辨出来");
  const {id:project_id}=await call("createProject",{name:"无线电能传多远？",goal:"双纸稿切换",script});
  const path=process.env.DIRECTOR_TEST_BROWSER;
  browser=await chromium.launch(path?{executablePath:path,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
  const page=await browser.newPage({viewport:{width:430,height:1030},deviceScaleFactor:2,isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  const url=base+"/?module=projects&project="+project_id;
  await page.goto(url);
  const deck=page.locator(".manuscript-stack");
  const savedSheet=page.locator('[data-sheet=read]');
  const workSheet=page.locator('[data-sheet=edit]');
  const toDraft=page.getByRole("button",{name:"翻到改稿",exact:true});
  const toRead=page.getByRole("button",{name:"翻到初稿",exact:true});
  const working=page.getByRole("textbox",{name:"文案正文",exact:true});
  const read=page.getByRole("article",{name:"读稿正文"});
  const visibleText=()=>read.locator("[data-text-start]").evaluateAll(parts=>parts.map(part=>part.textContent).join("\n\n"));
  await toDraft.waitFor();
  const versions=(await call("getProject",{id:project_id})).versions;
  assert.equal(await deck.locator(".manuscript-sheet").count(),2);
  assert.equal(await savedSheet.getAttribute("data-front"),"true");
  await deck.evaluate(el=>el.scrollIntoView({block:"start"}));
  const surface=await deck.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const tone=getComputedStyle(el).backgroundColor.match(/\d+/g)?.slice(0,3).map(Number);
    return {tone, outsideIsDesk:document.elementFromPoint(r.left+4,r.top+4)===el,
      edges:[...el.querySelectorAll(".manuscript-sheet")].map(sheet=>{
        const css=getComputedStyle(sheet);
        return [css.borderTopLeftRadius,css.borderTopRightRadius,css.borderBottomRightRadius,css.borderBottomLeftRadius,
          css.clipPath,getComputedStyle(sheet,"::after").content];
      })};
  });
  assert.ok(surface.tone.every(value=>value<88),"the desk outside both sheets has a dark base");
  assert.equal(surface.outsideIsDesk,true,"the dark outside area is not part of either sheet");
  assert.deepEqual(surface.edges,[["0px","0px","0px","0px","none",'""'],["0px","0px","0px","0px","none","none"]]);

  assert.equal(await visibleText(),script);
  const readY=(await savedSheet.boundingBox()).y;
  const editY=(await workSheet.boundingBox()).y;
  assert.ok(readY-editY>=43.5,`the back edge is exposed by about 44px (measured ${readY-editY}px)`);
  const curlState=await deck.locator(".manuscript-sheet").evaluateAll(sheets=>sheets.map(sheet=>({
    mask:getComputedStyle(sheet).maskImage.includes("svg"), art:getComputedStyle(sheet,"::after").backgroundImage.includes("svg"),
    size:getComputedStyle(sheet).getPropertyValue("--ms-curl-size").trim(), motion:getComputedStyle(sheet).animationName,
  })));
  assert.deepEqual(curlState,[
    {mask:true,art:true,size:"68px",motion:"none"},
    {mask:false,art:false,size:"0px",motion:"none"},
  ],"only the upper sheet curls and reduced motion keeps the static curl");
  const texture=await savedSheet.evaluate(el=>getComputedStyle(el).backgroundImage);
  assert.ok(texture.includes("image/svg+xml")||texture.includes("manuscript-stock"),"paper fiber asset is active");
  await toDraft.tap();
  await working.waitFor();
  assert.equal(await workSheet.getAttribute("data-front"),"true");
  assert.equal(await savedSheet.locator("[inert]").textContent(),script);
  assert.equal(await working.inputValue(),script);
  await working.fill(draft);
  await page.getByRole("textbox",{name:"修改原因",exact:true}).fill("把收到信号和读懂信号区分开");
  const proof=process.env.DIRECTOR_PAPER_PROOF;
  const shot=async name=>{
    const crop=await page.addStyleTag({content:".manuscript-stack {max-block-size:410px;overflow:hidden}"});
    try {await deck.screenshot({path:resolve(proof,name)});}
    finally {await crop.evaluate(el=>el.remove());}
  };
  if(proof){
    mkdirSync(proof,{recursive:true});
    await page.evaluate(()=>document.fonts.ready);
    await working.focus();
    await working.blur();
    await shot("draft.png");
  }
  await toRead.focus();
  await toRead.press("Enter");
  await read.waitFor();
  assert.equal(await savedSheet.getAttribute("data-front"),"true");
  assert.equal(await visibleText(),script,"switching back shows the real saved version, not the draft");
  assert.equal(await workSheet.locator("[inert]").textContent(),draft);
  assert.equal(await working.count(),0,"hidden worksheet is not a keyboard-editable surface");
  assert.equal(await page.getByRole("button",{name:"诊断选段",exact:true}).isDisabled(),true);
  if(proof) {
    await page.getByRole("button",{name:"段落目录",exact:true}).filter({visible:true}).first().click();
    await shot("original.png");
    await deck.screenshot({path:resolve(proof,"desk-overview.png")});
  }
  for(const w of [320,390,430,1200]){
    await page.setViewportSize({width:w,height:1030});
    assert.equal(await deck.evaluate(el=>el.scrollWidth>el.clientWidth),false,`stack horizontal overflow at ${w}px`);
  }
  await page.setViewportSize({width:390,height:1030});
  await page.reload();
  await toDraft.tap();
  assert.equal(await working.inputValue(),draft,"switching and reloading preserve the unsaved draft");
  await page.setViewportSize({width:320,height:1030});
  assert.equal(await deck.evaluate(el=>el.scrollWidth>el.clientWidth),false,"edit desk horizontal overflow at 320px");
  await page.setViewportSize({width:390,height:1030});
  assert.equal(await page.getByRole("textbox",{name:"修改原因",exact:true}).inputValue(),"把收到信号和读懂信号区分开");
  assert.deepEqual((await call("getProject",{id:project_id})).versions,versions,"switching never saves a version");
  await page.getByRole("button",{name:"对照编辑稿",exact:true}).click();
  await page.getByRole("region",{name:"文案版本对照",exact:true}).waitFor();
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.getByText("读稿",{exact:true}).and(page.locator(".text-editor-views span")).click();
  await toDraft.waitFor();
  await toDraft.tap();
  await working.waitFor();
  const takeCorner=async (ms)=>{
    return workSheet.evaluate((el,t)=>{
      const a=el.getAnimations().find(a=>a.animationName==="manuscript-corner-turn");
      if(!a)throw Error("Switching to the front must start a corner animation");
      a.pause();a.currentTime=t;
      return parseFloat(getComputedStyle(el).getPropertyValue("--ms-curl-size"));
    },ms);
  };
  const start=await takeCorner(0), mid=await takeCorner(110), end=await takeCorner(380);
  assert.equal(start,0); assert.ok(mid>15&&mid<75,`intermediate curl ${mid}px`);assert.equal(end,68);
  assert.equal(await savedSheet.evaluate(el=>getComputedStyle(el).maskImage),"none","the sheet returned to the back stays flat");
  if(proof&&process.env.DIRECTOR_CURL_FRAMES){
    // Lower corner, sampled from the actual browser transition with the same
    // page scale. Pause at each sample to get deterministic evidence.
    await deck.evaluate(el=>{
      el.scrollIntoView({block:"end",behavior:"instant"});
      let mark=document.createElement("div");
      mark.id="curl-capture";
      mark.setAttribute("aria-hidden","true");
      mark.style.cssText="position:absolute;right:0;bottom:0;width:min(236px,100%);height:184px;pointer-events:none;z-index:10";
      el.append(mark);
    });
    for(let frame=0;frame<18;frame++){
      const time=Math.min(380,Math.max(0,(frame-2)*35));
      await takeCorner(time);
      await page.locator("#curl-capture").screenshot({path:resolve(proof,`curl-${String(frame).padStart(2,"0")}.png`)});
    }
  }
  assert.deepEqual(errors,[]);
  console.log("PASS: touch and keyboard swap two offset sheets, immutable saved text, preserved draft and reason, comparison, four viewport sizes.");
}catch(error){console.error(logs);throw error;}
finally{await browser?.close();service.kill();}
