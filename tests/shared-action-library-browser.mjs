// Verification uses the actual Forma editor and canonical online resources,
// then one shared action drives three real renderers through their host adapters.
import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {mkdir,copyFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {promisify} from "node:util";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {createServer} from "vite";
import {testDir} from "../scripts/lib/test-work.mjs";
import {verifyVideoOutput,mediaTool} from "../scripts/lib/video-output.mjs";
const exec=promisify(execFile),root=process.cwd(),fixture=testDir("shared-action-browser"),port=process.env.DIRECTOR_SHARED_ACTION_PORT??"18926",proofPort=18927,base="http://127.0.0.1:"+port;
await mkdir(resolve(fixture,"deliverables"));
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},stdio:["ignore","pipe","pipe"]});
const stopped=new Promise(r=>service.once("close",r));let logs="",browser,vite;
for(const stream of [service.stdout,service.stderr])stream.on("data",d=>logs=(logs+d).slice(-6000));
async function action(action,args){const r=await fetch(base+"/actions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,args})});const j=await r.json();assert.ok(j.ok,j.error);return j.data;}
async function until(fn,why){for(let i=0;i<180;i++){if(await fn())return;await delay(150)}throw Error(why);}
try{
 await until(async()=>{if(service.exitCode!==null)throw Error(logs);return fetch(base+"/api/health").then(r=>r.json()).then(j=>j.pid===service.pid).catch(()=>false)},"service startup");
 // public façade imports only these two loopback canonical files.
 for(const path of ["/shared/skeletal-motion/limb-ik.mjs","/shared/skeletal-motion/public-sign-carry.mjs"]){
  const r=await fetch(base+path);assert.equal(r.status,200);assert.match(r.headers.get("content-type"),/javascript|ecmascript/);
  assert.equal((await fetch(base+path,{headers:{"sec-fetch-site":"cross-site"}})).status,403);
 }
 const {id:project_id}=await action("createProject",{name:"共享动作库测试",goal:"验证原生伸手/收回动作",script:""});
 const stage={title:"共享伸手",duration:2.4,camera:{position:[2,1.7,5],target:[0,1,0],fov:35,keys:[]},objects:[{id:"actor",name:"角色样本",kind:"actor",color:"#79b7d0",position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],keys:[],gesture:"idle"}]};
 await action("saveStoryStage",{project_id,expected_revision:0,stage});
 const executablePath=process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER;
 browser=await chromium.launch(executablePath?{executablePath,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]}:{channel:"msedge",headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1}),issues=[];
 page.on("pageerror",e=>issues.push(e.message));
 await page.goto(base+"/?module=design&project="+project_id+"&designView=story");
 // Browser imports prove the live resource facade resolves to the exact same
 // function object, not a second executable copy.
 assert.equal(await page.evaluate(async()=>{const a=await import("/guides/design-assets/public-sign-figure/motion/spatial/pose.mjs");
 const b=await import("/shared/skeletal-motion/public-sign-carry.mjs");
 return a.createPublicSignMotion===b.createPublicSignMotion;}),true);
 const editor=page.getByRole("region",{name:"剧情影棚编辑器",exact:true});
 await editor.locator('[data-story-webgl="ready"]').waitFor();
 await editor.getByRole("list",{name:"场景对象"}).getByRole("button",{name:/角色样本/}).click();
 await editor.getByRole("combobox",{name:"表演",exact:true}).selectOption("reach");
 await editor.getByRole("button",{name:"保存场景",exact:true}).click();
 await editor.getByText("已保存 · r2",{exact:true}).waitFor();
 const saved=await action("getStoryStage",{project_id});assert.equal(saved.stage.objects[0].gesture,"reach");
 await page.reload();await editor.getByRole("list",{name:"场景对象"}).getByRole("button",{name:/角色样本/}).click();
 assert.equal(await editor.getByRole("combobox",{name:"表演",exact:true}).inputValue(),"reach");
 assert.deepEqual(issues,[]);
 await page.close();
 // Direct import of the three production adapters, no copied animation logic.
 vite=await createServer({configFile:false,root,server:{host:"127.0.0.1",port:proofPort,strictPort:true},optimizeDeps:{entries:["tests/fixtures/shared-action-showcase.html"]}});
 await vite.listen();
 const preview=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});
 preview.on("pageerror",e=>issues.push(e.message));
 await preview.goto("http://127.0.0.1:"+proofPort+"/tests/fixtures/shared-action-showcase.html");
 await preview.waitForFunction(()=>typeof window.renderSharedAction==="function",{},{timeout:90000});
 const frameAt=t=>preview.evaluate(time=>window.renderSharedAction(time),t);
 await frameAt(.95);const first=await preview.screenshot();
 await frameAt(3.15);await frameAt(.95);const repeat=await preview.screenshot();
 assert.deepEqual(first,repeat,"absolute-time screenshot drift");
 const frames=58,fps=12,hashes=new Set();let maxDirectionError=0;
 for(let i=0;i<frames;i++){
  const result=await frameAt(i/fps);assert.equal(result.roles,12);hashes.add(result.model);
  maxDirectionError=Math.max(maxDirectionError,result.maxDirectionError);
  await preview.screenshot({path:resolve(fixture,"frame-"+String(i).padStart(4,"0")+".png")});
 }
 assert.equal(hashes.size,1);assert.ok(maxDirectionError<1e-6);
 assert.deepEqual(issues,[]);
 const movie=resolve(fixture,"shared-actions.mp4");
 await exec(mediaTool("ffmpeg"),["-nostdin","-v","error","-framerate",String(fps),"-i",resolve(fixture,"frame-%04d.png"),"-frames:v",String(frames),"-c:v","libx264","-threads","2","-crf","18","-pix_fmt","yuv420p","-movflags","+faststart","-n",movie],{timeout:90000});
 const verified=await verifyVideoOutput(movie,{width:1280,height:720,frames,fps});
 const report={...verified,roles:12,modelSHA:[...hashes][0],maxDirectionError,exactSeek:true,actualEditorSaved:true,liveFacadeIdentity:true};
 if(process.env.DIRECTOR_SHARED_ACTION_PROOF_DIR){
  const proof=resolve(process.env.DIRECTOR_SHARED_ACTION_PROOF_DIR);await mkdir(proof,{recursive:true});
  await copyFile(movie,resolve(proof,"shared-actions.mp4"));await writeFile(resolve(proof,"shared-actions-report.json"),JSON.stringify(report,null,2)+"\n");
 }
 console.log("PASS shared action editor, public source facade, same-time three role render.",JSON.stringify(report));
}finally{await browser?.close();await vite?.close();if(service.exitCode===null)service.kill();await stopped;}
