import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { directorCall } from "../scripts/lib/director-api.mjs";

const port=process.env.DIRECTOR_TEST_PORT || "18773";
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
  const lines=[
    "这一次先把距离尺放在画面左侧，随后用 24 fps 播放，第三格停住。",
    "先在距离尺旁录一遍；这段以 24 fps 播放，画面到第三格时停住。",
    "先沿着距离尺拍一遍，随后用 24 fps 播放，第三格停住。",
  ];
  const script=lines.join("\n\n");
  const {id:project_id}=await call("createProject",{name:"距离尺小样",goal:"排版对照只影响读稿显示",script});
  const path=process.env.DIRECTOR_TEST_BROWSER;
  browser=await chromium.launch(path?{executablePath:path,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
  const page=await browser.newPage({viewport:{width:390,height:900},deviceScaleFactor:1.5});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(base+"/?module=projects&project="+project_id);
  const read=page.getByRole("article",{name:"读稿正文"});
  const toolbar=page.getByRole("group",{name:"排版试演"});
  const original=toolbar.getByRole("button",{name:"原排版"});
  const trial=toolbar.getByRole("button",{name:"数字与单位同行"});
  const paragraphs=read.locator("p[data-text-start]");
  await original.waitFor();
  await page.evaluate(()=>document.fonts.ready.then(()=>{}));
  const measure=()=>paragraphs.evaluateAll(nodes=>nodes.map(p=>{
    const text=p.textContent;
    const offset=text.indexOf("24 fps");
    const y=(index)=>{
      const walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
      let n,pos=0;
      while(n=walker.nextNode()){
        if(index<pos+n.length){
          const r=new Range();r.setStart(n,index-pos);r.setEnd(n,index-pos+1);return r.getBoundingClientRect().top;
        }
        pos+=n.length;
      }
    };
    return {text,width:p.getBoundingClientRect().width,split:Math.abs(y(offset)-y(offset+5))>1,overflow:p.scrollWidth>p.clientWidth};
  }));
  let width=390, A;
  for(const w of [390,360,375,414,430,320,...Array.from({length:111},(_,i)=>320+i)]){
    await page.setViewportSize({width:w,height:900});
    A=await measure();
    if(A.some(row=>row.split)){width=w;break;}
  }
  const affected=A.findIndex(r=>r.split);
  assert.ok(affected>=0,"browser must show a real wrap in the original reader");
  assert.equal(await original.getAttribute("aria-pressed"),"true");
  const docBefore=await call("getProject",{id:project_id});
  const proof=process.env.DIRECTOR_TYPESETTING_PROOF;
  if(proof)mkdirSync(proof,{recursive:true});
  const card=page.getByRole("region",{name:"文案编辑"});
  if(proof)await card.screenshot({path:resolve(proof,"forma-reader-A.png")});
  await trial.click();
  const B=await measure();
  assert.deepEqual(A.map(r=>[r.text,r.width]),B.map(r=>[r.text,r.width]));
  assert.ok(!B.some(r=>r.split||r.overflow));
  if(proof){await card.screenshot({path:resolve(proof,"forma-reader-B.png")});await read.screenshot({path:resolve(proof,"forma-paper-read.png")});}
  for(const w of [320,390]){
    await page.setViewportSize({width:w,height:900});
    await read.evaluate(el=>el.style.setProperty("--test-font-scale","2"));
    await page.addStyleTag({content:".text-editor .text-editor-paragraph>p {font-size:calc(17px * var(--test-font-scale, 1))}"});
    assert.ok(!(await measure()).some(r=>r.overflow));
  }
  await read.evaluate(el=>el.style.removeProperty("--test-font-scale"));
  await page.setViewportSize({width,height:900});
  const p=paragraphs.nth(affected);
  const chosen=await p.evaluate(p=>{
    const unit=p.querySelector(".text-editor-unit");
    const r=new Range();r.setStart(unit.previousSibling,unit.previousSibling.length-1);r.setEnd(unit.firstChild,4);
    const sel=getSelection();sel.removeAllRanges();sel.addRange(r);
    return r.toString();
  });
  assert.ok(chosen.endsWith("24 f"),chosen);
  await page.getByRole("button",{name:"批注所选文字",exact:true}).click();
  await page.getByRole("textbox",{name:"批注内容",exact:true}).fill("这条批注跨过数字单位组的边界");
  await page.getByRole("button",{name:"保存批注",exact:true}).click();
  await page.getByText("这条批注跨过数字单位组的边界",{exact:true}).waitFor();
  await page.getByRole("button",{name:"定位原文",exact:true}).click();
  const marked=()=>p.locator("mark").evaluateAll(nodes=>nodes.map(n=>n.textContent).join(""));
  assert.equal(await marked(),chosen);
  await original.click();
  assert.equal(await marked(),chosen);
  await trial.click();
  assert.equal(await marked(),chosen);
  const docAfter=await call("getProject",{id:project_id});
  assert.deepEqual(docAfter.versions,docBefore.versions);
  // The reader remains the same paper; only the chosen paragraph swaps to
  // a field. Normal double-click remains text selection.
  await p.dblclick();
  assert.equal(await page.getByRole("textbox",{name:"本段正文",exact:true}).count(),0);
  await p.dblclick({modifiers:["Alt"]});
  const field=page.getByRole("textbox",{name:"本段正文",exact:true});
  await field.waitFor();
  assert.equal(await field.inputValue(),lines[affected]);
  assert.equal(await field.locator("xpath=ancestor::section[@data-paragraph]").getAttribute("data-paragraph"),
    String(lines.slice(0,affected).join("\n\n").length+(affected?2:0)));
  assert.equal(await read.locator(".manuscript-paper-tab").innerText().then(x=>x.split("\n")[0]),"改稿 · 本段");
  if(proof){await card.screenshot({path:resolve(proof,"forma-reader-edit.png")});await read.screenshot({path:resolve(proof,"forma-paper-edit.png")});}
  await field.fill(lines[affected].replace("停住","暂停"));
  await page.getByRole("textbox",{name:"修改原因",exact:true}).fill("让最后一句指令更清楚");
  await page.getByRole("button",{name:"保存为新版本",exact:true}).click();
  await page.getByRole("radio",{name:"读稿",exact:true}).isChecked().then(async value=>{
    if(!value)await page.locator('.text-editor[data-view="read"]').waitFor();
  });
  assert.equal(await paragraphs.nth(affected).textContent(),lines[affected].replace("停住","暂停"));
  assert.equal(await paragraphs.nth(affected).locator("xpath=..").getAttribute("data-paper-edited"),"true");
  await page.locator(".text-editor-views span").getByText("对照",{exact:true}).click();
  await page.getByText("查看历史正文",{exact:true}).waitFor();

  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({viewport:width,affected,baseline:A,candidate:B,selection:chosen,noVersionChangeOnToggle:true,inPlaceSaveAndCompare:true}));
}catch(error){console.error(logs);throw error;}
finally{await browser?.close();service.kill();}
