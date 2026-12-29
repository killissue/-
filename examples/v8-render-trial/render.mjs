import {spawn} from "node:child_process";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve,join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {story,FPS,DURATION,FRAMES} from "./story.mjs";
import {verifyVideoOutput,probeStreams} from "../../scripts/lib/video-output.mjs";

const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,"../.."),out=resolve(process.argv[2]??join(root,"work/v8-render-trial"));
await mkdir(out,{recursive:true});
const lib=join(out,"library"),dir=join(lib,"guides/design-assets/real-foley-evening"),del=join(out,"deliverables");
await mkdir(dir,{recursive:true});await mkdir(del,{recursive:true});
await writeFile(join(lib,"guides/design-assets/catalog.json"),JSON.stringify({resources:[{id:"real-foley-evening",kind:"sound",title:"傍晚村落",summary:"试片环境声",keywords:["环境声"],source:"Forma",files:[{label:"傍晚",ref:"/guides/design-assets/real-foley-evening/village-evening.mp3"}]}]}));
const {copyFile}=await import("node:fs/promises");
await copyFile(resolve(root,"library/guides/design-assets/real-foley-evening/village-evening.mp3"),join(dir,"village-evening.mp3"));
const port=Number(process.env.FORMA_V8_TRIAL_PORT??18981),base="http://127.0.0.1:"+port;
process.env.DIRECTOR_DATA_DIR=join(out,"data");process.env.DIRECTOR_URL=base;
const service=spawn(process.env.DIRECTOR_TEST_BUN??"bun",["runtime/server.ts"],{cwd:root,env:{...process.env,DIRECTOR_PORT:String(port),DIRECTOR_DATA_DIR:join(out,"data"),DIRECTOR_LIBRARY_DIR:lib,DIRECTOR_DELIVERABLES_DIR:del},stdio:["ignore","pipe","pipe"]});
let log="",browser;for(const stream of [service.stdout,service.stderr])stream.on("data",d=>{log=(log+d.toString()).slice(-8000)});
const stopped=new Promise(r=>service.once("close",r));
async function post(url,body){const {controlAuthHeaders}=await import("../../scripts/lib/control-auth.mjs");const res=await fetch(base+url,{method:"POST",headers:await controlAuthHeaders(base,{"content-type":"application/json"}),body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});const d=await res.json();if(!res.ok||!d.ok)throw Error(url+" "+JSON.stringify(d).slice(0,1400));return d.data;}
const action=(name,args)=>post("/actions",{action:name,args});
try{
 for(let i=0;i<200;i++){const h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(h?.pid===service.pid)break;if(i===199||service.exitCode!==null)throw Error(log);await delay(100)}
 const stage=story(root);await writeFile(join(out,"stage.json"),JSON.stringify(stage,null,2));
 const {id:project_id}=await action("createProject",{name:"V8 苔青溪谷试片",goal:"观众能看出苔青走近石台，飞鸟字化成信笺，晚霞光影与环境声跟着溪谷场推进。",script:"苔青在溪谷边等到一封来信。"});
 await action("setProjectFps",{project_id,fps:FPS});
 await action("upsertScene",{project_id,slug:"letter",title:"溪谷来信",intent:"苔青走近石台，文字聚成信笺",dur_frames:FRAMES});
 const preview=await action("getStoryStage",{project_id,director:true,preview:{expected_revision:0,operations:[{kind:"update_scene",changes:{title:stage.title}}]},sample_seconds:[0,2]});
 if(preview.revision!==0||preview.stage.render_direction)throw Error("预演污染了空场景");
 const saved=await action("saveStoryStage",{project_id,expected_revision:0,stage});
 const sampled=await action("getStoryStage",{project_id,sample_seconds:[0,2,3.2]});
 const directed=await action("operateCreativeDraft",{project_id,target:"studio",intent:"read"});
 if(!directed.state?.stage?.render_direction||directed.state.stage.objects[0].actor_look.persona!=="moss")throw Error("工作台未读到试片场景");
 browser=await chromium.launch({executablePath:process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER,headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 await page.goto(base+"/story-still.html");await page.waitForFunction(()=>typeof window.formaOpenStoryCapture==="function");
 if(!await page.evaluate(s=>window.formaOpenStoryCapture(s,{width:960,height:540}),saved.stage))throw Error("载入失败 "+await page.evaluate(()=>window.formaStoryCaptureError));
 for(const t of [0.4,1.4,2.2,3.4]){
  const img=await page.evaluate(t=>window.formaCaptureStoryFrame(t,"raster"),t);if(!img)throw Error("frame "+t);
  await writeFile(join(out,"shot-"+t+".png"),Buffer.from(img.split(",")[1],"base64"));
 }
 await page.evaluate(()=>window.formaCloseStoryCapture());
 const started=await post("/api/story-stage-export",{op:"start",project_id,expected_revision:saved.revision,fps:FPS,render_mode:"raster",resolution:"540p"});
 let result,last=0;for(let i=0;i<2400;i++){result=await post("/api/story-stage-export",{op:"status",id:started.id});if(result.state!=="working")break;if(result.progress-last>.15){last=result.progress;console.log("render",last)}await delay(250)}
 if(result?.state!=="ready")throw Error("导出失败 "+JSON.stringify(result));
 const movie=join(out,"moss-valley-letter.mp4");
 const response=await fetch(base+"/api/story-stage-export/"+started.id+".mp4");if(!response.ok)throw Error("download");
 await writeFile(movie,Buffer.from(await response.arrayBuffer()));
 const media=await verifyVideoOutput(movie,{width:960,height:540,fps:FPS,frames:result.frames});
 const streams=(await probeStreams(movie)).streams.map(s=>s.codec_name);
 if(!streams.includes("h264")||!streams.includes("aac"))throw Error("缺少画面或环境声轨 "+streams.join(","));
 const latest=await action("getStoryStage",{project_id});if(latest.revision!==saved.revision)throw Error("revision drift");
 await writeFile(join(out,"evidence.json"),JSON.stringify({status:"passed",project_id,revision:saved.revision,duration:DURATION,media,streams,preview_guard:{revision:preview.revision,saved_render_direction:!!preview.stage.render_direction},samples:sampled.samples,capability:["forma-spatial-stage","forma-render-direction"]},null,2));
 console.log("V8 TRIAL PASS",{project_id,revision:saved.revision,media,streams,out});
}catch(error){console.error(error,log);process.exitCode=1}
finally{await browser?.close();if(service.exitCode===null){service.kill();await stopped}}
