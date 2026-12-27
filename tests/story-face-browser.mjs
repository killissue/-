import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdir,writeFile,readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {facePreset,neutralFace} from "../shared/skeletal-motion/facial-expression.ts";
import {verifyVideoOutput} from "../scripts/lib/video-output.mjs";
import {sampleBoxGlb} from "./helpers/model-glb.ts";
const out=resolve(process.argv[2]??"work/face-browser-proof"),port=18953,base="http://127.0.0.1:"+port;
await mkdir(out);const library=resolve(out,"library"),assets=resolve(library,"guides/design-assets");await mkdir(assets,{recursive:true});await writeFile(resolve(assets,"catalog.json"),'{"resources":[]}');
await mkdir(resolve(out,"deliverables"));
const service=spawn(process.env.DIRECTOR_TEST_BUN??"bun",["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:String(port),DIRECTOR_DATA_DIR:resolve(out,"data"),DIRECTOR_LIBRARY_DIR:library,DIRECTOR_DELIVERABLES_DIR:resolve(out,"deliverables")},stdio:["ignore","pipe","pipe"]});
let logs="",browser;for(const stream of [service.stdout,service.stderr])stream.on("data",d=>logs=(logs+d).slice(-5000));
const ended=new Promise(r=>service.once("exit",r));
const assertReady=async()=>{for(let i=0;i<200;i++){const h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(h?.pid===service.pid)return;if(service.exitCode!==null)break;await delay(100);}throw Error(logs);};
async function post(url,body,ok=true){const r=await fetch(base+url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const d=await r.json();assert.equal(d.ok,ok,JSON.stringify(d));return d.data??d.error;}
const action=(action,args,ok)=>post("/actions",{action,args},ok);
function morphFixture(){
 const b=sampleBoxGlb(),length=b.readUInt32LE(12),d=JSON.parse(b.subarray(20,20+length).toString()),pos=b.subarray(28+length),delta=Buffer.alloc(pos.length);
 for(let i=0;i<pos.length;i+=12){const x=pos.readFloatLE(i),y=pos.readFloatLE(i+4);delta.writeFloatLE(x*.45,i);delta.writeFloatLE(y>0?.65:0,i+4);delta.writeFloatLE(0,i+8);}
 d.bufferViews.push({buffer:0,byteOffset:pos.length,byteLength:delta.length,target:34962});
 d.accessors.push({bufferView:1,componentType:5126,count:36,type:"VEC3",min:[-.45,0,0],max:[.45,.65,0]});
 d.meshes[0].primitives[0].targets=[{POSITION:1}];d.meshes[0].extras={targetNames:["Smile"]};d.meshes[0].weights=[.15];d.buffers[0].byteLength=pos.length+delta.length;
 let json=JSON.stringify(d);json=json.padEnd(Math.ceil(Buffer.byteLength(json)/4)*4," ");const chunk=(n,tag)=>{const x=Buffer.alloc(8);x.writeUInt32LE(n);x.write(tag,4);return x;};
 const head=Buffer.alloc(12);head.write("glTF");head.writeUInt32LE(2,4);head.writeUInt32LE(28+Buffer.byteLength(json)+pos.length+delta.length,8);
 return Buffer.concat([head,chunk(Buffer.byteLength(json),"JSON"),Buffer.from(json),chunk(pos.length+delta.length,"BIN\0"),pos,delta]);
}
try{
 await assertReady();
 const {id:project_id}=await action("createProject",{name:"Forma 表情控制验证",goal:"独立面部关键帧和身体表演",script:"小人发现意外，微笑，眨眼，思考，伤心，放松。"});
 const actor={id:"actor",name:"表情演员",kind:"actor",position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],color:"#dfaa5d",gesture:"idle",keys:[
  {time:3.7,position:[0,0,0],rotation:[0,0,0],gesture:"wave"},{time:4.6,position:[0,0,0],rotation:[0,0,0],gesture:"idle"}]};
 const stage={title:"表情控制 · 角色表演",duration:7,camera:{position:[.04,1.61,.92],target:[0,1.51,0],fov:45,keys:[
  {time:3.4,position:[.04,1.61,.92],target:[0,1.51,0]},{time:3.7,position:[.25,1.65,1.7],target:[0,1.31,0],cut:true},{time:4.7,position:[.04,1.61,.92],target:[0,1.51,0],cut:true}
 ]},environment:{floor_color:"#3b4e60",background_color:"#263848",light_color:"#fff3d9",light_intensity:2.3,fill_intensity:1.0,light_position:[-4,6,5]},objects:[actor]};
 const initial=await action("saveStoryStage",{project_id,expected_revision:0,stage});
 browser=await chromium.launch({executablePath:process.env.DIRECTOR_DEBUG_BROWSER,headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const page=await browser.newPage({viewport:{width:1500,height:1000}});const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base+"/?module=design&project="+project_id+"&designView=story");
 const editor=page.getByRole("region",{name:"剧情影棚编辑器",exact:true});await editor.getByRole("list",{name:"场景对象"}).getByRole("button",{name:/表情演员/}).click();
 await page.locator(".story-face-panel > summary").click();
 await page.getByRole("button",{name:"启用表情轨",exact:true}).click();
 const seek=async t=>{await editor.getByRole("slider",{name:"播放位置（秒）"}).fill(String(t));};
 const preset=async (t,name)=>{await seek(t);await editor.getByRole("button",{name,exact:true}).click();};
 await preset(0,"中性");await preset(.85,"惊讶");await preset(1.65,"开心");
 await seek(2.15);await editor.getByRole("button",{name:"插入眨眼",exact:true}).click();
 await preset(2.9,"开心");await preset(3.65,"专注");await preset(4.7,"悲伤");await preset(5.55,"放松");await preset(6.45,"开心");
 await seek(1.65);await editor.getByRole("button",{name:"保存场景",exact:true}).click();
 await editor.getByText("已保存 · r2",{exact:true}).waitFor();
 const saved=await action("getStoryStage",{project_id});
 assert.deepEqual(saved.stage.objects[0].keys,initial.stage.objects[0].keys);
 assert.equal(saved.stage.objects[0].face.keys.length,11);assert.equal(saved.stage.objects[0].face.keys.find(k=>k.time===1.65).values.smile,.94);
 await page.screenshot({path:resolve(out,"editor.png")});
 // Reload, then verify the independently persisted expression lane.
 await page.reload();await editor.getByRole("list",{name:"场景对象"}).getByRole("button",{name:/表情演员/}).click();
 assert.equal(await page.getByRole("region",{name:"剧情影棚编辑器"}).locator(".story-face-rail button").count(),11);
 await writeFile(resolve(out,"stage.json"),JSON.stringify(saved.stage,null,2));
 const still=await browser.newPage({viewport:{width:960,height:540}});await still.goto(base+"/story-still.html");
 await still.waitForFunction(()=>typeof window.formaOpenStoryCapture==="function");
 assert.equal(await still.evaluate(s=>window.formaOpenStoryCapture(s,{width:960,height:540}),saved.stage),true);
 async function frame(t){let png=await still.evaluate(t=>window.formaCaptureStoryFrame(t,"raster"),t);assert.ok(png);return Buffer.from(png.split(",")[1],"base64");}
 const neutral=await frame(0),surprise=await frame(.85),smile=await frame(1.65),blink=await frame(2.27),sad=await frame(4.7);
 assert.notDeepEqual(neutral,surprise);assert.notDeepEqual(smile,blink);assert.notDeepEqual(smile,sad);
 assert.deepEqual(await frame(1.65),smile);
 for(const [name,img] of [["neutral",neutral],["surprise",surprise],["smile",smile],["blink",blink],["sad",sad]])await writeFile(resolve(out,name+".png"),img);
 await still.evaluate(()=>window.formaCloseStoryCapture());
 // Create an actual GLB morph target and prove the original native capture
 // reacts to a mapped channel, then fails closed on an absent target.
 const stored=await action("saveDesignResource",{catalog:"design-assets",id:"face-morph-proof",expected:null,entry:{kind:"model",title:"形变验证",summary:"真实 GLB morph target",keywords:["表情"]},files:[{role:"file",name:"morph.glb",data_base64:morphFixture().toString("base64")}]});
 const file=stored.entry.files[0],pin={resource_id:stored.entry.id,ref:file.ref,sha256:file.model.sha256,bytes:file.model.bytes};
 const mesh={title:"形变验证",duration:2,camera:{position:[0,1,4],target:[0,1,0],fov:42,keys:[]},objects:[{id:"morph",name:"模型",kind:"model",model:pin,position:[0,.8,0],rotation:[0,0,0],scale:[1,1,1],color:"#fffFFF",keys:[],face:{base:neutralFace(),keys:[{time:1,values:{...neutralFace(),smile:1},ease:"linear"}],binding:{model_sha256:pin.sha256,targets:{smile:"Smile"}}}}]};
 assert.equal(await still.evaluate(s=>window.formaOpenStoryCapture(s,{width:960,height:540}),mesh),true);
 const m0=await frame(0),m1=await frame(1);assert.notDeepEqual(m0,m1);assert.deepEqual(await frame(0),m0);
 await writeFile(resolve(out,"morph-before.png"),m0);await writeFile(resolve(out,"morph-after.png"),m1);
 await still.evaluate(()=>window.formaCloseStoryCapture());
 mesh.objects[0].face.binding.targets.smile="Missing";
 const opened=await still.evaluate(s=>window.formaOpenStoryCapture(s,{width:960,height:540}),mesh);
 assert.equal(opened,false);
 assert.deepEqual(errors,[]);
 await browser.close();browser=undefined;
 console.log("UI, persisted track, native deterministic seek, actual GLB morph and invalid target rejection PASS");
 const started=await post("/api/story-stage-export",{op:"start",project_id,expected_revision:saved.revision,fps:24,render_mode:"raster",resolution:"540p"});
 let done,last=0;for(let i=0;i<3600;i++){done=await post("/api/story-stage-export",{op:"status",id:started.id});if(done.state!=="working")break;if(done.progress-last>.15){last=done.progress;console.log("export",last);}await delay(250);}
 assert.equal(done.state,"ready",JSON.stringify(done)+logs);assert.equal(done.frames,168);
 const media=resolve(out,"native-face.mp4"),res=await fetch(base+"/api/story-stage-export/"+started.id+".mp4");assert.equal(res.status,200);await writeFile(media,Buffer.from(await res.arrayBuffer()));
 const verified=await verifyVideoOutput(media,{width:960,height:540,fps:24,frames:168});
 await writeFile(resolve(out,"evidence.json"),JSON.stringify({status:"passed",ui:true,faceKeys:saved.stage.objects[0].face.keys.length,bodyPreserved:true,seekExact:true,morphVerified:true,missingMorphRejected:true,revision:saved.revision,media:verified},null,2));console.log("PASS",verified);
}finally{await browser?.close();if(service.exitCode===null){service.kill();await ended;}}
