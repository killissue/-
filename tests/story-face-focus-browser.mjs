// Test the new non-authoring facial inspection camera through real UI.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {facePreset,neutralFace} from "../shared/skeletal-motion/facial-expression.ts";
const out=resolve(process.argv[2]),port=18954,base="http://127.0.0.1:"+port;
await mkdir(out);await mkdir(resolve(out,"deliverables"));
const service=spawn("bun",["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:String(port),DIRECTOR_DATA_DIR:resolve(out,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(out,"deliverables")},stdio:"ignore"});
let browser;const ended=new Promise(r=>service.once("exit",r));
async function action(action,args){const r=await fetch(base+"/actions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,args})});const d=await r.json();assert.equal(d.ok,true,JSON.stringify(d));return d.data;}
try{
 for(let i=0;i<200;i++){let h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(h?.pid===service.pid)break;if(i===199)throw Error("server timeout");await delay(100)}
 const {id:project_id}=await action("createProject",{goal:"面部特写验证"});
 const stage={title:"面部特写",duration:3,camera:{position:[0,2.2,7],target:[0,1,0],fov:42,keys:[]},objects:[{id:"actor",name:"表情演员",kind:"actor",color:"#dfaa5d",position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],gesture:"idle",keys:[{time:1,position:[1,0,0],rotation:[0,0,0]}],face:{base:facePreset("happy"),keys:[{time:1,values:facePreset("surprised"),ease:"smooth"}]}}]};
 const saved=await action("saveStoryStage",{project_id,expected_revision:0,stage});
 browser=await chromium.launch({executablePath:process.env.DIRECTOR_DEBUG_BROWSER,headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const page=await browser.newPage({viewport:{width:1500,height:1160}});const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base+"/?module=design&project="+project_id+"&designView=story");
 const region=page.getByRole("region",{name:"剧情影棚编辑器",exact:true}),vp=page.getByTestId("story-viewport");
 await region.getByRole("list",{name:"场景对象"}).getByRole("button",{name:/表情演员/}).click();
 await vp.and(page.locator("[data-story-webgl=ready]")).waitFor();
 const camera=async()=>{await delay(160);return (await vp.getAttribute("data-story-camera")).split(",").map(Number);};
 const original=await camera();
 await region.getByRole("button",{name:"面部特写",exact:true}).click();
 await page.waitForFunction(()=>{const p=document.querySelector("[data-story-viewport]")?.getAttribute("data-story-camera")?.split(",").map(Number);return !!p&&Math.hypot(p[0],p[1]-1.6,p[2])<1.2;});let focused=await camera();
 assert.ok(Math.hypot(focused[0],focused[1]-1.6,focused[2])<1.2);
 await page.locator(".story-face-panel > summary").click();await page.screenshot({path:resolve(out,"focus-editor.png")});
 await region.getByRole("slider",{name:"播放位置（秒）"}).fill("1");await page.waitForFunction(x=>{const p=document.querySelector("[data-story-viewport]")?.getAttribute("data-story-camera")?.split(",").map(Number);return !!p&&p[0]-x>.8;},focused[0]);let follow=await camera();assert.ok(follow[0]-focused[0]>.8);
 await region.getByRole("button",{name:"排练视角",exact:true}).click();await page.waitForFunction(original=>{const p=document.querySelector("[data-story-viewport]")?.getAttribute("data-story-camera")?.split(",").map(Number);return !!p&&Math.hypot(...p.map((x,i)=>x-original[i]))<.005;},original);let restored=await camera();assert.ok(Math.hypot(...restored.map((x,i)=>x-original[i]))<.005);
 const latest=await action("getStoryStage",{project_id});assert.deepEqual(latest.stage,saved.stage);assert.equal(latest.revision,saved.revision);assert.deepEqual(errors,[]);
 await writeFile(resolve(out,"focus-evidence.json"),JSON.stringify({status:"passed",original,focused,follow,restored,stageUnchanged:true},null,2));console.log("PASS non-authoring face close-up follows sampled actor and restores previous inspection",original,focused,follow,restored);
}finally{await browser?.close();if(service.exitCode===null){service.kill();await ended;}}
