import {spawn,execFileSync} from "node:child_process";
import {mkdir,writeFile,readFile} from "node:fs/promises";
import {resolve,join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {createHash} from "node:crypto";
import {chromium} from "playwright";
import {makeStage,compiled,FPS,FRAMES} from "./story.mjs";
import {buildAssets} from "./assets.mjs";
import {verifyVideoOutput} from "../../../scripts/lib/video-output.mjs";
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,"../../.."),out=resolve(process.argv[2]??join(root,"work/rule-adventure-toy"));
const previewOnly=process.argv.includes("--preview-only"),renderOnly=process.argv.includes("--render-only");
const lib=join(out,"library"),dir=join(lib,"guides/design-assets"),del=join(out,"deliverables"),models=join(out,"source-models");
for(const d of [out,dir,del,models])await mkdir(d,{recursive:true});
if(!renderOnly)await writeFile(join(dir,"catalog.json"),'{"resources":[]}');
const port=Number(process.env.FORMA_TOY_PORT??18986),base="http://127.0.0.1:"+port;
const service=spawn(process.execPath,["runtime/server.ts"],{cwd:root,env:{...process.env,DIRECTOR_PORT:String(port),DIRECTOR_DATA_DIR:join(out,"data"),DIRECTOR_LIBRARY_DIR:lib,DIRECTOR_DELIVERABLES_DIR:del},stdio:["ignore","pipe","pipe"]});
let log="",browser;for(const stream of [service.stdout,service.stderr])stream.on("data",d=>{log=(log+d.toString()).slice(-12000)});
const stopped=new Promise(r=>service.once("close",r));
const hash=b=>createHash("sha256").update(b).digest("hex");
async function post(url,body){const {controlAuthHeaders}=await import("../../../scripts/lib/control-auth.mjs");const res=await fetch(base+url,{method:"POST",headers:await controlAuthHeaders(base,{"content-type":"application/json"}),body:JSON.stringify(body),signal:AbortSignal.timeout(120000)});const d=await res.json();if(!res.ok||!d.ok)throw Error(url+" "+JSON.stringify(d).slice(0,1800));return d.data}
const action=(action,args)=>post("/actions",{action,args});
let evidence,saved;
try{
 for(let i=0;i<200;i++){const h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(h?.pid===service.pid)break;if(i===199||service.exitCode!==null)throw Error(log);await delay(120)}
 if(renderOnly){evidence=JSON.parse(await readFile(join(out,"evidence.json"),"utf8"));saved=await action("getStoryStage",{project_id:evidence.project_id});if(saved.revision!==evidence.revision)throw Error("Scene changed")}
 else{
  const ref={};
  for(const id of await buildAssets(models)){
   const bytes=await readFile(join(models,id+".glb"));
   const store=await action("saveDesignResource",{catalog:"design-assets",id:"toy-"+id.toLowerCase(),expected:null,entry:{kind:"model",title:"玩具工房 · "+id,summary:"原创玩具场景模型",keywords:["玩具","机械","规则冒险"]},files:[{role:"file",name:id+".glb",data_base64:bytes.toString("base64")}]});
   const file=store.entry.files[0];ref[id]={resource_id:store.entry.id,ref:file.ref,sha256:file.model.sha256,bytes:file.model.bytes};
  }
  const stage=makeStage(ref);await writeFile(join(out,"stage.json"),JSON.stringify(stage,null,2));
  const {id:project_id}=await action("createProject",{name:"给春天开一扇门 · 三维玩具工房",goal:"同一规则冒险文稿与事件轨的三维玩具美术变体",script:"小机器人看见缺光的幼苗，闸门挡路；推门失败，试着转手轮移动配重，发现远端配重使闸门上升。确认锁止后通过，将电池插入底座让幼苗恢复补光。" });
  await action("setProjectFps",{project_id,fps:FPS});
  for(const s of compiled.track.shots)await action("upsertScene",{project_id,slug:s.id,title:s.label,intent:s.label,dur_frames:s.frames});
  const view=await action("getDesignSpace",{project_id});
  const savedTrack=await action("applyDesignSpace",{project_id,expected_revision:view.revision,actor:"ai",operation:{kind:"story_event_track",track:{script_version:view.script_version,track:compiled.track}}});
  saved=await action("saveStoryStage",{project_id,expected_revision:0,stage});
  browser=await chromium.launch({executablePath:process.env.DIRECTOR_DEBUG_BROWSER,headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const page=await browser.newPage({viewport:{width:1280,height:720}});let errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(base+"/story-still.html");await page.waitForFunction(()=>typeof window.formaOpenStoryCapture==="function");
  if(!await page.evaluate(s=>window.formaOpenStoryCapture(s,{width:1280,height:720}),saved.stage))throw Error(await page.evaluate(()=>window.formaStoryCaptureError));
  async function snap(f,name){const img=await page.evaluate(t=>window.formaCaptureStoryFrame(t,"raster"),f/FPS);if(!img)throw Error("frame "+f);const b=Buffer.from(img.split(",")[1],"base64");await writeFile(join(out,name+".png"),b);return hash(b)}
  const moments={};for(const f of [48,116,151,257,278,340,380,412,476,542,610]){moments[f]=await snap(f,"frame-"+f);console.log("preview",f)}
  const a=await snap(380,"seek-a"),b=await snap(610,"seek-b"),c=await snap(380,"seek-c");
  if(a!==c||a===b||errors.length)throw Error("Native seek/page check failed "+errors.join(";"));
  await page.evaluate(()=>window.formaCloseStoryCapture());await browser.close();browser=null;
  evidence={status:"preview-passed",route:"native 3D story-stage raster",project_id,revision:saved.revision,eventTrackRevision:savedTrack.state.story_event_track.track_revision,eventTrackSha256:hash(await readFile(join(here,"../event-track.json"))),assetPins:ref,stageObjects:stage.objects.length,keys:stage.objects.reduce((s,o)=>s+o.keys.length,0),moments,repeatSeek:true,pageErrors:errors,limitations:["same shared semantic track; native authored spatial keys, not rigid-body physics","toy plastic GLB materials, original geometry, no screen-space texture"]};
  await writeFile(join(out,"evidence.json"),JSON.stringify(evidence,null,2));console.log("PREVIEW PASS");
 }
 if(!previewOnly){
  const started=await post("/api/story-stage-export",{op:"start",project_id:evidence.project_id,expected_revision:saved.revision,fps:FPS,render_mode:"raster",resolution:"720p"});let result,last=0;
  for(let i=0;i<9000;i++){result=await post("/api/story-stage-export",{op:"status",id:started.id});if(result.state!=="working")break;if(result.progress-last>.05){last=result.progress;console.log("render",last)}await delay(450)}
  if(result?.state!=="ready"||result.frames!==FRAMES)throw Error("Native export failed "+JSON.stringify(result));
  const response=await fetch(base+"/api/story-stage-export/"+started.id+".mp4");if(!response.ok)throw Error("Download");
  const movie=join(out,"toy-native-silent.mp4");await writeFile(movie,Buffer.from(await response.arrayBuffer()));const media=await verifyVideoOutput(movie,{width:1280,height:720,fps:FPS,frames:FRAMES});execFileSync("ffmpeg",["-v","error","-xerror","-i",movie,"-f","null","-"]);
  await writeFile(join(out,"evidence.json"),JSON.stringify({...evidence,status:"passed",media,decodePassed:true,sha256:hash(await readFile(movie))},null,2));console.log("RENDER PASS",media)
 }
}catch(e){console.error(e,log);process.exitCode=1}
finally{await browser?.close();if(service.exitCode===null){service.kill();await stopped}}
