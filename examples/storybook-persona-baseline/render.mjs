import {spawn} from "node:child_process";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve,join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {story,isolated,plan,FPS,DURATION,FRAMES} from "./story.mjs";
import {storybookPersonaIds} from "../../shared/storybook-persona.ts";
import {verifyVideoOutput} from "../../scripts/lib/video-output.mjs";
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,"../.."),out=resolve(process.argv[2]),preview=process.argv.includes("--preview");
await mkdir(out,{recursive:true});const lib=join(out,"library"),dir=join(lib,"guides/design-assets"),del=join(out,"deliverables");
await mkdir(dir,{recursive:true});await mkdir(del,{recursive:true});await writeFile(join(dir,"catalog.json"),'{"resources":[]}');
const port=Number(process.env.FORMA_PERSONA_PORT??18971),base="http://127.0.0.1:"+port;
const service=spawn(process.env.DIRECTOR_TEST_BUN??"bun",["runtime/server.ts"],{cwd:root,env:{...process.env,DIRECTOR_PORT:String(port),DIRECTOR_DATA_DIR:join(out,"data"),DIRECTOR_LIBRARY_DIR:lib,DIRECTOR_DELIVERABLES_DIR:del},stdio:["ignore","pipe","pipe"]});
let log="",browser;for(const stream of [service.stdout,service.stderr])stream.on("data",d=>{log=(log+d.toString()).slice(-8000)});
const stopped=new Promise(r=>service.once("close",r));
async function post(url,body){const {controlAuthHeaders}=await import("../../scripts/lib/control-auth.mjs");let res=await fetch(base+url,{method:"POST",headers:await controlAuthHeaders(base,{"content-type":"application/json"}),body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});let d=await res.json();if(!res.ok||!d.ok)throw Error(url+" "+JSON.stringify(d).slice(0,1400));return d.data;}
const action=(action,args)=>post("/actions",{action,args});
try{
 for(let i=0;i<200;i++){let h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(h?.pid===service.pid)break;if(i===199||service.exitCode!==null)throw Error(log);await delay(100)}
 const stage=story();await writeFile(join(out,"plan.json"),JSON.stringify(plan.plan,null,2));await writeFile(join(out,"stage.json"),JSON.stringify(stage,null,2));
 const {id:project_id}=await action("createProject",{name:"纸墨居民",goal:"全新四名角色风格、三维转面与表情表演",script:"四位纸墨居民，依次表演和转面。"});
 await action("setProjectFps",{project_id,fps:FPS});for(const s of plan.plan.shots)await action("upsertScene",{project_id,slug:s.id,title:s.label,intent:s.label,dur_frames:s.frames});
 const saved=await action("saveStoryStage",{project_id,expected_revision:0,stage});
 console.log("native stage saved",project_id,saved.revision);
 if(preview){
  browser=await chromium.launch({executablePath:process.env.DIRECTOR_DEBUG_BROWSER,headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const page=await browser.newPage({viewport:{width:1280,height:720}});page.on("pageerror",e=>console.error("PAGE",e.message));
  await page.goto(base+"/story-still.html");await page.waitForFunction(()=>typeof window.formaOpenStoryCapture==="function");
  async function open(s){if(!await page.evaluate(s=>window.formaOpenStoryCapture(s,{width:1280,height:720}),s))throw Error("载入失败 "+await page.evaluate(()=>window.formaStoryCaptureError));}
  async function snap(t,name){const img=await page.evaluate(t=>window.formaCaptureStoryFrame(t,"raster"),t);if(!img)throw Error("frame "+t);await writeFile(join(out,name+".png"),Buffer.from(img.split(",")[1],"base64"));}
  await open(saved.stage);
  for(const t of [.6,1.8,2.2,3.5,5.5,7.5,8.6,9.8]) await snap(t,"shot-"+t);
  await snap(3.5,"seek-a");await snap(9,"seek-b");await snap(3.5,"seek-c");
  await page.evaluate(()=>window.formaCloseStoryCapture());
  for(const id of storybookPersonaIds){
   for(const angle of [0,45,180]){
    const s=isolated(id,angle);await open(s);await snap(.5,id+"-"+angle);await page.evaluate(()=>window.formaCloseStoryCapture());
   }
   await open(isolated(id,0,true));await snap(.5,id+"-face");await page.evaluate(()=>window.formaCloseStoryCapture());
  }
  console.log("PREVIEW PASS");
 }else{
  const started=await post("/api/story-stage-export",{op:"start",project_id,expected_revision:saved.revision,fps:FPS,render_mode:"raster",resolution:"720p"});let result,last=0;
  for(let i=0;i<9000;i++){result=await post("/api/story-stage-export",{op:"status",id:started.id});if(result.state!=="working")break;if(result.progress-last>.1){last=result.progress;console.log("render",last);}await delay(400);}
  if(result?.state!=="ready"||result.frames!==FRAMES)throw Error("导出失败 "+JSON.stringify(result));
  const response=await fetch(base+"/api/story-stage-export/"+started.id+".mp4");if(!response.ok)throw Error("download");
  const movie=join(out,"native-personas.mp4");await writeFile(movie,Buffer.from(await response.arrayBuffer()));const media=await verifyVideoOutput(movie,{width:1280,height:720,fps:FPS,frames:FRAMES});
  const latest=await action("getStoryStage",{project_id});if(latest.revision!==saved.revision)throw Error("revision drift");
  await writeFile(join(out,"native-evidence.json"),JSON.stringify({status:"passed",media,project_id,revision:saved.revision},null,2));console.log("RENDER PASS",media);
 }
}catch(e){console.error(e,log);process.exitCode=1;}
finally{await browser?.close();if(service.exitCode===null){service.kill();await stopped;}}
