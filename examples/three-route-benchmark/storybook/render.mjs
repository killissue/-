import {spawn,execFileSync} from "node:child_process";
import {mkdir,writeFile,readFile} from "node:fs/promises";
import {resolve,join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {createHash} from "node:crypto";
import {chromium} from "playwright";
import {story,plan,FPS,DURATION,FRAMES,routeClock} from "./story.mjs";
import {buildAssets} from "./assets.mjs";
import {verifyVideoOutput} from "../../../scripts/lib/video-output.mjs";
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,"../../.."),out=resolve(process.argv[2]??join(here,"output")),previewOnly=process.argv.includes("--preview-only");
await mkdir(out,{recursive:true});const lib=join(out,"library"),dir=join(lib,"guides/design-assets"),del=join(out,"deliverables"),models=join(out,"source-models");
await mkdir(dir,{recursive:true});await mkdir(del,{recursive:true});await mkdir(models,{recursive:true});await writeFile(join(dir,"catalog.json"),'{"resources":[]}');
const port=Number(process.env.FORMA_PERSONA_PORT??18986),base="http://127.0.0.1:"+port;
const service=spawn(process.execPath,["runtime/server.ts"],{cwd:root,env:{...process.env,DIRECTOR_PORT:String(port),DIRECTOR_DATA_DIR:join(out,"data"),DIRECTOR_LIBRARY_DIR:lib,DIRECTOR_DELIVERABLES_DIR:del},stdio:["ignore","pipe","pipe"]});
let log="",browser;for(const stream of [service.stdout,service.stderr])stream.on("data",d=>{log=(log+d.toString()).slice(-8000)});
const stopped=new Promise(r=>service.once("close",r));
async function post(url,body){const {controlAuthHeaders}=await import("../../../scripts/lib/control-auth.mjs");let res=await fetch(base+url,{method:"POST",headers:await controlAuthHeaders(base,{"content-type":"application/json"}),body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});let d=await res.json();if(!res.ok||!d.ok)throw Error(url+" "+JSON.stringify(d).slice(0,1600));return d.data;}
const action=(action,args)=>post("/actions",{action,args});
const hash=b=>createHash("sha256").update(b).digest("hex");
try{
 for(let i=0;i<200;i++){let h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(h?.pid===service.pid)break;if(i===199||service.exitCode!==null)throw Error(log);await delay(100)}
 const ref={};
 for(const id of await buildAssets(models)){
  const bytes=await readFile(join(models,id+".glb"));
  const store=await action("saveDesignResource",{catalog:"design-assets",id:"night-"+id,expected:null,entry:{kind:"model",title:"把光还给夜晚 · "+id,summary:"原创场景模型",keywords:["夜晚","萤火虫"]},files:[{role:"file",name:id+".glb",data_base64:bytes.toString("base64")}]});
  const file=store.entry.files[0];ref[id]={resource_id:store.entry.id,ref:file.ref,sha256:file.model.sha256,bytes:file.model.bytes};console.log("native asset pinned",id,file.model.bytes);
 }
 const stage=story(ref);await writeFile(join(out,"plan.json"),JSON.stringify(plan.plan,null,2));await writeFile(join(out,"stage.json"),JSON.stringify(stage,null,2));
 const {id:project_id}=await action("createProject",{name:"把光还给夜晚",goal:"原生三渲二技术路线基准",script:"小枣发现萤火虫，捕入玻璃罐，察觉光暗，释放萤火虫；更多光点照亮回家路。"});
 await action("setProjectFps",{project_id,fps:FPS});for(const s of plan.plan.shots)await action("upsertScene",{project_id,slug:s.id,title:s.label,intent:s.label,dur_frames:s.frames});
 const initial=await action("getDesignSpace",{project_id});
 const savedTrack=await action("applyDesignSpace",{project_id,expected_revision:initial.revision,actor:"ai",operation:{kind:"story_event_track",track:{script_version:initial.script_version,track:routeClock.shared.track}}});
 const saved=await action("saveStoryStage",{project_id,expected_revision:0,stage});console.log("native stage saved",project_id,saved.revision);
 browser=await chromium.launch({executablePath:process.env.DIRECTOR_DEBUG_BROWSER,headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const page=await browser.newPage({viewport:{width:1280,height:720}});const pageErrors=[];page.on("pageerror",e=>pageErrors.push(e.message));
 await page.goto(base+"/story-still.html");await page.waitForFunction(()=>typeof window.formaOpenStoryCapture==="function");
 if(!await page.evaluate(s=>window.formaOpenStoryCapture(s,{width:1280,height:720}),saved.stage))throw Error(await page.evaluate(()=>window.formaStoryCaptureError));
 async function snap(t,name){const img=await page.evaluate(t=>window.formaCaptureStoryFrame(t,"raster"),t);if(!img)throw Error("frame "+t);const b=Buffer.from(img.split(",")[1],"base64");await writeFile(join(out,name+".png"),b);return hash(b);}
 const moments={};for(const t of [1.5,3.4,4.7,6.4,8.4,9.7,12.8,14.7,218/FPS,224/FPS,236/FPS,244/FPS]){moments[t]=await snap(t,"shot-"+t);console.log("preview",t);}
 const seekA=await snap(6.4,"seek-a"),seekB=await snap(12.8,"seek-b"),seekC=await snap(6.4,"seek-c");
 if(seekA!==seekC||seekA===seekB||pageErrors.length)throw Error("Native seek/page check failed "+pageErrors.join(";"));
 await page.evaluate(()=>window.formaCloseStoryCapture());await browser.close();browser=null;
 const evidence={status:"preview-passed",route:"native story-stage raster",revision:saved.revision,assetPins:ref,project_id,stageObjects:stage.objects.length,eventTrackRevision:savedTrack.state.story_event_track.track_revision,eventTrackSha256:hash(await readFile(join(here,"../event-track.json"))),releaseFrame:routeClock.shared.eventFrame("release"),moments,repeatSeek:true,pageErrors,limitations:["原创GLB场景与玻璃罐/木塞; native paper-ink Coral persona and shared authored facial expressions/gestures","萤火虫由局部透明星体表示；未声称真实光学散射或环境动态照明","捕捉用手动作、罐盖及萤火虫的同步关键帧表现，不是通用抓取求解或物理碰撞模拟","刻意静音；无全屏纹理或后期遮罩"]};
 await writeFile(join(out,"evidence.json"),JSON.stringify(evidence,null,2));console.log("PREVIEW PASS");
 if(!previewOnly){
  const started=await post("/api/story-stage-export",{op:"start",project_id,expected_revision:saved.revision,fps:FPS,render_mode:"raster",resolution:"720p"});let result,last=0;
  for(let i=0;i<9000;i++){result=await post("/api/story-stage-export",{op:"status",id:started.id});if(result.state!=="working")break;if(result.progress-last>.08){last=result.progress;console.log("render",last);}await delay(400);}
  if(result?.state!=="ready"||result.frames!==FRAMES)throw Error("导出失败 "+JSON.stringify(result));
  const response=await fetch(base+"/api/story-stage-export/"+started.id+".mp4");if(!response.ok)throw Error("download");
  const movie=join(out,"native-storybook.mp4");await writeFile(movie,Buffer.from(await response.arrayBuffer()));
  const media=await verifyVideoOutput(movie,{width:1280,height:720,fps:FPS,frames:FRAMES});
  const latest=await action("getStoryStage",{project_id});if(latest.revision!==saved.revision)throw Error("revision drift");
  execFileSync("ffmpeg",["-v","error","-xerror","-i",movie,"-f","null","-"]);
  await writeFile(join(out,"evidence.json"),JSON.stringify({...evidence,status:"passed",media,decodePassed:true,sha256:hash(await readFile(movie))},null,2));console.log("RENDER PASS",media);
 }
}catch(e){console.error(e,log);process.exitCode=1;}
finally{await browser?.close();if(service.exitCode===null){service.kill();await stopped;}}
