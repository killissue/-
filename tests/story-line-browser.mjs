import assert from "node:assert/strict";
import * as T from "three";
import {spawn} from "node:child_process";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {facePreset,neutralFace} from "../shared/skeletal-motion/facial-expression.ts";
import {stagePose} from "../shared/skeletal-motion/actor-motion.mjs";
import {storyStageSchema,evaluateStoryStage} from "../shared/story-stage.ts";
import {compileAnimationStack} from "../shared/motion-score.ts";
import {verifyVideoOutput} from "../scripts/lib/video-output.mjs";
const out=resolve(process.argv[2]??"work/story-line-proof"),port=18958,base="http://127.0.0.1:"+port;
await mkdir(out);await mkdir(resolve(out,"deliverables"));
const service=spawn(process.env.DIRECTOR_TEST_BUN??"bun",["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:String(port),DIRECTOR_DATA_DIR:resolve(out,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(out,"deliverables")},stdio:["ignore","pipe","pipe"]});
let logs="",browser;for(const stream of [service.stdout,service.stderr])stream.on("data",d=>logs=(logs+d).slice(-5000));const stopped=new Promise(r=>service.once("close",r));
async function post(path,args){const response=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(args)});const d=await response.json();assert.ok(response.ok&&d.ok,JSON.stringify(d));return d.data;}
const action=(action,args)=>post("/actions",{action,args});
const look={kind:"line-art",ink:"#24353a",stroke:.0042},root=[-.4,0,.05],ballScale=.15,grasp=3.375,release=4.5;
const key=(time,values)=>({time,values,ease:"smooth"});
const pos=(time,position,rotation=[0,0,0],gesture)=>({time,position,rotation,...(gesture?{gesture}:{})});
const hand=t=>{const v=stagePose("reach",t).joints.rightHand;return [root[0]+v[0],root[1]+v[1]+.04-ballScale*.5,root[2]+v[2]+.09];};
const actor={id:"little",name:"清线小人",kind:"actor",color:"#a9ced0",position:root,rotation:[0,0,0],scale:[1,1,1],gesture:"idle",
 actor_look:look,keys:[pos(2.4,root,[0,0,0],"reach"),pos(release,root,[0,0,0],"reach"),pos(4.85,root,[0,0,0],"idle"),pos(6.8,root,[0,-18,0],"wave"),pos(8.6,root,[0,0,0],"idle")],
 face:{base:neutralFace(),keys:[key(.8,{...neutralFace(),lookLeft:.65,browRaise:.23}),key(1.75,{...facePreset("focused",.5),lookLeft:.8}),key(2.45,{...facePreset("surprised",1),lookLeft:.5}),key(3.375,facePreset("happy",.78)),key(3.95,facePreset("happy",1)),key(4.5,{...facePreset("surprised",.65),lookRight:.8}),key(5.25,{...facePreset("focused",.6),lookRight:1}),key(6.1,{...facePreset("happy",.8),lookRight:.6}),key(7.12,facePreset("happy",1)),key(7.24,{...facePreset("happy",1),blinkRight:1}),key(7.39,facePreset("happy",1)),key(8.6,facePreset("relaxed",1))]}};
const fly={id:"light",name:"金色信号",kind:"sphere",color:"#e2ac49",position:[1.02,.68,-.32],rotation:[0,0,0],scale:[ballScale,ballScale,ballScale],keys:[
 pos(1,[.98,.91,-.25]),pos(1.65,[.7,1.32,.12]),pos(2.15,[.15,1.56,.4]),pos(2.75,[-.28,1.38,.44]),pos(grasp,hand(grasp)),pos(release,hand(release)),pos(4.76,[-.18,1.72,.15]),pos(5.3,[-.7,1.64,-.34]),pos(5.72,[-1.25,1.85,-.55]),pos(6.48,[-1.5,1.85,-.5]),pos(7.08,[-.96,1.75,.28]),pos(7.85,[-.1,1.80,.36]),pos(8.6,[.9,1.75,.04])],
 contact:{target_id:actor.id,target_joint:"rightHand",start:grasp,end:release,anchor:[0,.5,0],target_anchor:[0,.04,.09]}};
const stage=storyStageSchema.parse({title:"小小的惊喜 · 三维清线",duration:9,environment:{floor_color:"#c6c7b9",background_color:"#e8e1d5",light_color:"#fff1d7",light_intensity:2.4,fill_intensity:.5,light_position:[-4,6,4]},
 camera:{position:[.8,2.1,5.2],target:[.0,1.12,-.03],fov:33,keys:[
 {time:1.7,position:[.45,1.94,4.8],target:[0,1.15,0],ease:"smooth"},
 {time:1.75,position:[-.34,1.66,1.35],target:[-.38,1.43,.05],fov:37,cut:true},
 {time:3.3,position:[-.05,1.68,1.36],target:[-.38,1.46,.05],ease:"smooth"},
 {time:3.375,position:[1.13,1.94,3.15],target:[-.32,1.16,0],fov:35,cut:true},
 {time:4.55,position:[.45,1.86,2.8],target:[-.35,1.25,0],ease:"smooth"},
 {time:4.6,position:[-.48,1.65,1.5],target:[-.45,1.51,0],fov:40,cut:true},
 {time:5.25,position:[-1.7,1.76,1.02],target:[-.55,1.48,-.04],ease:"smooth"},
 {time:6.2,position:[-1.88,1.73,-.86],target:[-.55,1.46,-.06],ease:"smooth"},
 {time:6.65,position:[-.38,1.65,-1.8],target:[-.43,1.42,-.03],ease:"smooth"},
 {time:6.75,position:[-.3,1.68,1.43],target:[-.38,1.45,.06],fov:38,cut:true},
 {time:8.1,position:[.1,1.76,1.65],target:[-.34,1.42,.07],ease:"smooth"},
 {time:9,position:[.65,2.2,4.4],target:[0,1.18,0],fov:37,ease:"smooth"}]},
 objects:[actor,fly,
 {id:"pedestal",name:"浅色展台",kind:"cylinder",position:[1,0,-.32],rotation:[0,0,0],scale:[.52,.66,.52],color:"#d6bba2",keys:[]},
 ]});
const clock=compileAnimationStack({schema:"forma-animation-stack/v1",fps:24,width:1280,height:720,shots:[
 {id:"notice",label:"光点出现",start:0,frames:42,adapter:"story-stage"},
 {id:"surprise",label:"惊讶",start:42,frames:39,adapter:"story-stage"},
 {id:"grasp",label:"掌心接触",start:81,frames:29,adapter:"story-stage"},
 {id:"orbit",label:"光点绕行 · 空间遮挡",start:110,frames:52,adapter:"story-stage"},
 {id:"smile",label:"回应与微笑",start:162,frames:54,adapter:"story-stage"}
 ],events:[{id:"notice",frame:24,kind:"authored",label:"看见光"},
 {id:"grasp",frame:grasp*24,kind:"contact-start",label:"接触"},
 {id:"release",frame:release*24,kind:"contact-release",label:"放开"},
 {id:"blink",frame:174,kind:"authored",label:"眨眼"}]});
try{
 for(let i=0;i<200;i++){const h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(h?.pid===service.pid)break;if(i===199||service.exitCode!==null)throw Error(logs);await delay(100);}
 const {id:project_id}=await action("createProject",{name:"小小的惊喜 · 3D清线",goal:"立体空间内的连续线条表演",script:"一个小人发现漂浮的光点，惊讶地张嘴，微笑抓住它；光点绕到身后，他回头之后又开心地眨眼。"});
 await action("setProjectFps",{project_id,fps:24});
 for(const s of clock.plan.shots)await action("upsertScene",{project_id,slug:s.id,title:s.label,intent:s.label,dur_frames:s.frames});
 const bare=structuredClone(stage);delete bare.objects[0].actor_look;
 const initial=await action("saveStoryStage",{project_id,expected_revision:0,stage:bare});
 browser=await chromium.launch({executablePath:process.env.DIRECTOR_DEBUG_BROWSER,headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const page=await browser.newPage({viewport:{width:1500,height:1100}});let errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base+"/?module=design&project="+project_id+"&designView=story");
 const editor=page.getByRole("region",{name:"剧情影棚编辑器",exact:true});
 await editor.getByRole("list",{name:"场景对象"}).getByRole("button",{name:/清线小人/}).click();
 await editor.getByRole("combobox",{name:"角色画风"}).selectOption("line-art");
 await editor.getByRole("button",{name:"保存场景",exact:true}).click();await editor.getByText("已保存 · r2",{exact:true}).waitFor();
 const saved=await action("getStoryStage",{project_id});assert.equal(saved.stage.objects[0].actor_look.kind,"line-art");assert.deepEqual(saved.stage.objects[0].keys,initial.stage.objects[0].keys);assert.deepEqual(saved.stage.objects[0].face,initial.stage.objects[0].face);
 await editor.getByRole("slider",{name:"播放位置（秒）"}).fill("2.45");await editor.getByRole("button",{name:"面部特写",exact:true}).click();await page.waitForFunction(()=>{const p=document.querySelector("[data-story-viewport]")?.getAttribute("data-story-camera")?.split(",").map(Number);return !!p&&Math.abs(p[2])<2;});
 await page.locator(".story-face-panel > summary").click();await page.screenshot({path:resolve(out,"editor.png")});
 await writeFile(resolve(out,"stage.json"),JSON.stringify(saved.stage,null,2));await writeFile(resolve(out,"plan.json"),JSON.stringify(clock.plan,null,2));
 const still=await browser.newPage({viewport:{width:960,height:540}});await still.goto(base+"/story-still.html");await still.waitForFunction(()=>typeof window.formaOpenStoryCapture==="function");
 const open=async s=>{assert.equal(await still.evaluate(s=>window.formaOpenStoryCapture(s,{width:960,height:540}),s),true);};
 const frame=async t=>{const png=await still.evaluate(t=>window.formaCaptureStoryFrame(t,"raster"),t);assert.ok(png);return Buffer.from(png.split(",")[1],"base64");};
 await open(saved.stage);for(const t of [.8,2.45,3.9,5.25,6.6,7.12,8.5])await writeFile(resolve(out,"p"+Math.round(t*100)+".png"),await frame(t));const exact=await frame(2.45);await frame(8);assert.deepEqual(await frame(2.45),exact);
 // Real raster negative controls: same camera, same pose, same time, only expression differs.
 const control=structuredClone(saved.stage);control.duration=1;const obj=control.objects[0];obj.position=[0,0,0];obj.rotation=[0,0,0];obj.keys=[];obj.gesture="idle";obj.face={base:facePreset("happy"),keys:[]};control.objects=[obj];
 control.camera={position:[0,1.65,1.5],target:[0,1.58,0],fov:38,keys:[]};
 await open(control);const frontA=await frame(0);control.objects[0].face.base=facePreset("surprised");await open(control);const frontB=await frame(0);assert.notDeepEqual(frontA,frontB);
 await writeFile(resolve(out,"front-happy.png"),frontA);await writeFile(resolve(out,"front-surprised.png"),frontB);
 control.camera.position=[0,1.65,-1.5];await open(control);const rearA=await frame(0);control.objects[0].face.base=facePreset("happy");await open(control);const rearB=await frame(0);assert.deepEqual(rearA,rearB);
 await writeFile(resolve(out,"rear.png"),rearA);
 control.camera.position=[0,1.65,1.5];control.objects.push({id:"mask",name:"遮挡板",kind:"box",position:[0,1.32,.42],rotation:[0,0,0],scale:[.62,.58,.06],color:"#d0a78a",keys:[]});
 await open(control);const coveredA=await frame(0);control.objects[0].face.base=facePreset("surprised");await open(control);const coveredB=await frame(0);assert.deepEqual(coveredA,coveredB);await writeFile(resolve(out,"occluded.png"),coveredA);assert.deepEqual(errors,[]);
 await browser.close();browser=undefined;
 const sampled=Array.from({length:216},(_,f)=>evaluateStoryStage(saved.stage,f/24));const contacts=sampled.flatMap(x=>x.diagnostics.contacts.filter(c=>c.object_id==="light"));
 assert.ok(contacts.length>20);assert.ok(contacts.every(x=>x.error<1e-8));
 console.log("Preview, UI, expression-only rear and foreground occlusion, deterministic seeks, contact PASS",contacts.length);
 const started=await post("/api/story-stage-export",{op:"start",project_id,expected_revision:saved.revision,fps:24,render_mode:"raster",resolution:"720p"});
 let result,last=0;for(let i=0;i<3600;i++){result=await post("/api/story-stage-export",{op:"status",id:started.id});if(result.state!=="working")break;if(result.progress-last>.15){last=result.progress;console.log("export",last);}await delay(200);}
 assert.equal(result.state,"ready",JSON.stringify(result)+logs);assert.equal(result.frames,216);
 const res=await fetch(base+"/api/story-stage-export/"+started.id+".mp4");assert.ok(res.ok);const mediaPath=resolve(out,"native-line.mp4");await writeFile(mediaPath,Buffer.from(await res.arrayBuffer()));
 const media=await verifyVideoOutput(mediaPath,{width:1280,height:720,fps:24,frames:216});
 await writeFile(resolve(out,"evidence.json"),JSON.stringify({status:"passed",ui:true,oldBodyUnchanged:true,frontExpressionPixelsDiffer:true,rearExpressionPixelsIdentical:true,opaqueForegroundOcclusionIdentical:true,seekExact:true,contactFrames:contacts.length,contactMaxError:Math.max(...contacts.map(c=>c.error)),revision:saved.revision,media},null,2));
 console.log("PASS",media);
}finally{await browser?.close();if(service.exitCode===null)service.kill();await stopped;}
