import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdir,writeFile,readFile} from "node:fs/promises";
import {existsSync} from "node:fs";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {DEFAULT_RENDER_DIRECTION} from "../shared/render-direction-schema.ts";
import {storyStageSchema} from "../shared/story-stage.ts";
import {verifyVideoOutput} from "../scripts/lib/video-output.mjs";
import {testDir} from "../scripts/lib/test-work.mjs";
const out=process.argv[2]?resolve(process.argv[2]):testDir("native-surface-proof");
if(process.argv[2])await mkdir(out);
await mkdir(resolve(out,"deliverables"));
const port=process.env.DIRECTOR_SURFACE_TEST_PORT??"18971",base="http://127.0.0.1:"+port;
const localBun=resolve("node_modules/bun/bin/bun.exe");
const browserPath=process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER??chromium.executablePath();
const service=spawn(process.env.DIRECTOR_TEST_BUN??(existsSync(localBun)?localBun:"bun"),["runtime/server.ts"],{env:{...process.env,DIRECTOR_DEBUG_BROWSER:browserPath,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(out,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(out,"deliverables")},stdio:["ignore","pipe","pipe"]});
let logs="",browser;for(const stream of [service.stdout,service.stderr])stream.on("data",v=>logs=(logs+v).slice(-5000));
const stopped=new Promise(r=>service.once("close",r));
async function post(path,args){const r=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json",Authorization:"Bearer "+(await readFile(resolve(out,"data","control-token"),"utf8")).trim()},body:JSON.stringify(args)});const j=await r.json();assert.ok(r.ok&&j.ok,JSON.stringify(j));return j.data}
const action=(action,args)=>post("/actions",{action,args});
const obj=(id,kind,color,position,scale,rotation=[0,0,0],keys=[])=>({id,name:id,kind,color,position,scale,rotation,keys});
const look={...DEFAULT_RENDER_DIRECTION,quality:"final",exposure:1.1,saturation:1.12,contrast:1.08,warmth:.03};
const stage=storyStageSchema.parse({
 title:"静水立柱 · 原生表面测试",duration:2,environment:{floor_color:"#203f4c",background_color:"#718c90",light_color:"#ffedce",light_intensity:3.4,fill_intensity:.4,light_position:[-5,5,3]},
 camera:{position:[4.3,2.7,8.5],target:[0,1.25,0],fov:44,keys:[{time:2,position:[3,2.5,7.1],target:[0,1.28,0],ease:"smooth"}]},
 objects:[
  obj("plinth","box","#7d8785",[0,0,0],[4.8,.32,2.7]),
  obj("left","box","#c4b89f",[-1.35,.32,0],[.62,2.6,.62]),
  obj("right","box","#c4b89f",[1.35,.32,0],[.62,2.6,.62]),
  obj("lintel","box","#d4a960",[0,2.92,0],[3.65,.23,.74]),
  obj("red-orb","sphere","#f45b46",[-.30,1.25,.21],[.8,.8,.8],[0,0,0],[{time:2,position:[.3,1.58,.21],rotation:[0,80,0]}]),
  obj("sloped-receiver","box","#b2b3a7",[2.25,.25,1.15],[.8,1.50,.85],[0,0,-54]),
  obj("caster","sphere","#525851",[2.18,1.6,1.15],[.40,.40,.40]),
 ],render_direction:look});
const full={floor_reflection:.73,reflection_ripple:.72,world_grain:.8,slope_shadows:true};
try{
 for(let i=0;i<300;i++){if(await fetch(base+"/api/health").then(r=>r.json()).then(j=>j.pid===service.pid).catch(()=>false))break;if(i===299||service.exitCode!==null)throw Error(logs);await delay(100);}
 const p=await action("createProject",{name:"静水立柱 · 原生表面测试",goal:"验证原生地面反射、纹理、阴影",script:""});
 const {revision}=await action("saveStoryStage",{project_id:p.id,expected_revision:0,stage});
 const patched=await action("patchStoryStage",{project_id:p.id,expected_revision:revision,operations:[{kind:"set_render_direction",changes:full}]});
 const next=await action("getStoryStage",{project_id:p.id,director:true});
 assert.deepEqual(next.stage.camera,stage.camera);assert.deepEqual(next.stage.objects,stage.objects);
 assert.deepEqual(next.stage.render_direction,{...look,...full});assert.equal(next.revision,patched.revision);
 browser=await chromium.launch({executablePath:browserPath,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const editorPage=await browser.newPage({viewport:{width:1440,height:960},deviceScaleFactor:1});
 await editorPage.goto(base+"/?module=design&project="+p.id+"&designView=story");
 const editor=editorPage.getByRole("region",{name:"剧情影棚编辑器",exact:true});
 await editor.locator(".render-direction-panel summary").first().click();
 await editor.getByText("空间表面与阴影（可选）",{exact:true}).click();
 assert.equal(await editor.getByLabel("地面镜像反射",{exact:true}).inputValue(),"0.73");
 assert.equal(await editor.getByLabel("水纹扰动",{exact:true}).inputValue(),"0.72");
 assert.equal(await editor.getByLabel("世界空间材质颗粒",{exact:true}).inputValue(),"0.8");
 assert.equal(await editor.getByLabel("阴影接收面坡度修正",{exact:true}).isChecked(),true);
 await editorPage.close();
 const page=await browser.newPage({viewport:{width:960,height:540},deviceScaleFactor:1});const errors=[];
 page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error"&&/WebGL|Shader|THREE/.test(m.text()))errors.push(m.text())});
 await page.goto(base+"/story-still.html");await page.waitForFunction(()=>typeof window.formaOpenStoryCapture==="function");
 async function open(s){const r=await page.evaluate(async s=>({ok:await window.formaOpenStoryCapture(s,{width:960,height:540}),error:window.formaStoryCaptureError}),s);assert.ok(r.ok,r.error)}
 async function frame(t,pass="beauty"){const r=await page.evaluate(async({t,pass})=>({png:await window.formaCaptureStoryFrame(t,"raster",pass),error:window.formaStoryCaptureError}),{t,pass});assert.ok(r.png,r.error);return Buffer.from(r.png.split(",")[1],"base64");}
 const variant=changes=>({...stage,render_direction:{...look,...changes}});
 await open(stage);const original=await frame(.65);await writeFile(resolve(out,"baseline.png"),original);
 await open(variant({floor_reflection:0,reflection_ripple:0,world_grain:0,slope_shadows:false}));assert.deepEqual(await frame(.65),original,"disabled settings changed legacy pixels");
 for(const [name,changes] of [["reflection",{floor_reflection:.73}],["grain",{world_grain:.8}],["slope",{slope_shadows:true}],["enabled",full]]){
  await open(variant(changes));const b=await frame(.65);assert.notDeepEqual(b,original,name+" had no visible change");
  await writeFile(resolve(out,name+".png"),b);
 }
 await open(next.stage);const a=await frame(.35);await frame(1.55);assert.deepEqual(await frame(.35),a,"out-of-order seek changed same-time beauty");
 const clay=await frame(.65,"clay");await open(stage);assert.deepEqual(await frame(.65,"clay"),clay,"effects leaked into clay pass");
 // Ripple is driven by time even without moving camera or actors.
 const staticScene={...stage,camera:{...stage.camera,keys:[]},objects:stage.objects.map(o=>({...o,keys:[]}))};
 await open({...staticScene,render_direction:{...look,floor_reflection:.75,reflection_ripple:.9}});
 const w1=await frame(.1),w2=await frame(1.1);assert.notDeepEqual(w1,w2);await frame(1.7);assert.deepEqual(await frame(.1),w1);
 assert.deepEqual(errors,[]);
 await browser.close();browser=undefined;
 // Actual saved-stage export, not an unrelated screenshot or renderer.
 const started=await post("/api/story-stage-export",{op:"start",project_id:p.id,expected_revision:next.revision,fps:12,render_mode:"raster",resolution:"540p"});
 let result;for(let i=0;i<1200;i++){result=await post("/api/story-stage-export",{op:"status",id:started.id});if(result.state!=="working")break;await delay(200);}
 assert.equal(result.state,"ready",JSON.stringify(result)+logs);assert.equal(result.frames,24);
 const res=await fetch(base+"/api/story-stage-export/"+started.id+".mp4",{headers:{Authorization:"Bearer "+(await readFile(resolve(out,"data","control-token"),"utf8")).trim()}});assert.ok(res.ok);
 const file=resolve(out,"native-surface.mp4");await writeFile(file,Buffer.from(await res.arrayBuffer()));
 const media=await verifyVideoOutput(file,{width:960,height:540,fps:12,frames:24});
 await writeFile(resolve(out,"evidence.json"),JSON.stringify({uiFields:true,legacyPixelsIdentical:true,singleOptionVisible:true,clayUnchanged:true,seekExact:true,rippleTimeDriven:true,revision:next.revision,media},null,2));
 console.log("PASS native surface actual API + WebGL + frozen MP4",JSON.stringify(media));
}finally{await browser?.close();if(service.exitCode===null)service.kill();await stopped;}
