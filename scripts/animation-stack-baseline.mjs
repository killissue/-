// Restored executable benchmark. Reuses the native project/preview/export APIs,
// existing Forma motion film, FFmpeg color conversion and Cinetic review.
import {spawn,execFile} from "node:child_process";
import {mkdir,writeFile,readFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {promisify} from "node:util";
import {setTimeout as delay} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {referenceStack,FPS,WIDTH,HEIGHT,INTRO,STAGE} from "../shared/animation-stack/reference.ts";
import {verifyVideoOutput,probeStreams,generatedSrgbToRec709Filter,mediaTool} from "./lib/video-output.mjs";
import {renderBrowser} from "./lib/media-tools.mjs";
import {controlAuthHeaders} from "./lib/control-auth.mjs";
const root=fileURLToPath(new URL("../",import.meta.url)),exec=promisify(execFile);
const folder=process.argv[2];if(!folder||process.argv.length!==3)throw Error("用法：node scripts/animation-stack-baseline.mjs 新目录");
const out=resolve(folder);await mkdir(out);
const data=join(out,"isolated"),deliverables=join(data,"deliverables");await mkdir(deliverables,{recursive:true});
const r=referenceStack(),{clock,stage,sampled,anchors,impactFrame}=r;
const json=async(p,x)=>writeFile(join(out,p),JSON.stringify(x,null,2)+"\n",{flag:"wx"});
await json("plan.json",clock.plan);await json("stage.json",stage);
const port=process.env.DIRECTOR_ANIMATION_BASELINE_PORT??"18935",base="http://127.0.0.1:"+port;
const env={...process.env,DIRECTOR_URL:base,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:join(data,"data"),DIRECTOR_DELIVERABLES_DIR:deliverables};
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve(root,"node_modules/bun/bin/bun.exe"):"bun");
const service=spawn(bun,["runtime/server.ts"],{cwd:root,env,stdio:["ignore","pipe","pipe"]});
let logs="",browser;for(const stream of [service.stdout,service.stderr])stream.on("data",d=>logs=(logs+d).slice(-5000));
const stopped=new Promise(resolve=>service.once("close",resolve));
const check=(condition,message)=>{if(!condition)throw Error(message)};
const run=(cmd,args,extra={})=>exec(cmd,args,{cwd:root,env,timeout:240000,maxBuffer:6_000_000,...extra});
async function post(path,args){const response=await fetch(base+path,{method:"POST",headers:await controlAuthHeaders(base,{"content-type":"application/json"}),body:JSON.stringify(args)});const d=await response.json();check(response.ok&&d.ok,path+": "+JSON.stringify(d).slice(0,900));return d.data;}
const action=(action,args)=>post("/actions",{action,args});
function foley(){
 const rate=48000,frames=clock.totalFrames*rate/FPS,pcm=new Float64Array(frames);let seed=120;
 const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296*2-1);
 const cues=[];for(const cue of clock.audioCues){const sample=Math.round(cue.seconds*rate),n=Math.min(frames-sample,Math.round(rate*(cue.sound==="thud"?.18:cue.sound==="swish"?.09:.032)));cues.push({...cue,sample,length:n});
  for(let i=0;i<n;i++){const t=i/rate,value=cue.sound==="thud"?(Math.sin(2*Math.PI*70*t)*.7+random()*.3)*Math.exp(-t*28):cue.sound==="swish"?random()*Math.sin(Math.PI*i/n)**1.5*.24:random()*Math.exp(-t*130);pcm[sample+i]+=value*.33*cue.gain*Math.min(1,i/12);}
 }
 const wav=Buffer.alloc(44+frames*4);wav.write("RIFF");wav.writeUInt32LE(wav.length-8,4);wav.write("WAVEfmt ",8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*4,28);wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(frames*4,40);
 for(let i=0;i<frames;i++){const v=Math.round(Math.max(-1,Math.min(1,pcm[i]))*32767);wav.writeInt16LE(v,44+i*4);wav.writeInt16LE(v,46+i*4);}return{wav,cues};
}
try{
 for(let i=0;i<200;i++){const h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(h?.pid===service.pid)break;if(i===199||service.exitCode!==null)throw Error(logs||"影棚启动失败");await delay(120);}
 const {id:project_id}=await action("createProject",{name:"Forma V1 基准恢复验收",goal:"二维、骨骼、物理、合成与色彩共享时间",script:"光点、接触、落地、回到二维。"});
 await action("setProjectFps",{project_id,fps:FPS});
 for(const s of clock.plan.shots)await action("upsertScene",{project_id,slug:s.id,title:s.label,intent:s.label,dur_frames:s.frames});
 const saved=await action("saveStoryStage",{project_id,expected_revision:0,stage});
 // Existing editable sketch API and actual SVG/GSAP sampling, rasterized only
 // to put that editable 2D lane in a small inset of the exported proof.
 const shape=(id,kind,x,y,w,h,fill,rotation=0)=>({id,name:id,kind,x,y,w,h,fill,rotation,stroke:"#172830",border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}});
 const sketch={title:"信号 · SVG/GSAP",anchor:null,aspect:"wide",fps:FPS,frames:INTRO,keyframes:[
  {id:"start",frame:0,background:"#233740",lockBackground:false,note:"",shapes:[shape("pulse","rect",12,36,12,23,"#f6ae37",-25),shape("target","ellipse",72,38,8,17,"#65b8bf")]},
  {id:"end",frame:INTRO-1,background:"#233740",lockBackground:false,note:"",shapes:[shape("pulse","rect",65,36,12,23,"#f6ae37",25),shape("target","ellipse",72,38,8,17,"#65b8bf")]}
 ]};
 const ds=await action("applyDesignSpace",{project_id,expected_revision:0,operation:{kind:"sketch",sketch_id:"signal-svg",sketch}});
 await json("svg-sketch.json",sketch);
 const req=(at,length)=>post("/api/frame-preview",{source:{kind:"sketch",project_id,sketch_id:"signal-svg"},at:{frame:at},length});
 const svg=await req(0,INTRO);check(svg.stills.length===INTRO,"SVG 区间不完整");
 const repeat=await req(17,1);check(repeat.stills[0].image===svg.stills[17].image,"SVG 重复求值漂移");
 const svgDir=join(out,"svg-frames");await mkdir(svgDir);
 browser=await chromium.launch({executablePath:renderBrowser([chromium.executablePath()]),headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const page=await browser.newPage({viewport:{width:288,height:162}});
 for(const f of svg.stills){const raw=Buffer.from(f.image.split(",")[1],"base64").toString("utf8");await page.setContent("<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}svg{width:100%;height:100%;display:block}</style>"+raw);await page.screenshot({path:join(svgDir,"frame-"+String(f.frame).padStart(4,"0")+".png")});}
 await browser.close();browser=undefined;
 const svgClip=join(out,"svg-gsap.mp4");await run(mediaTool("ffmpeg"),["-v","error","-n","-framerate",String(FPS),"-i",join(svgDir,"frame-%04d.png"),"-c:v","libx264","-threads","2","-crf","16","-pix_fmt","yuv420p",svgClip]);
 const canvas=(name,start,end)=>{const p=join(out,name+".json");return writeFile(p,JSON.stringify({scene:"animation-stack",fps:FPS,bpm:120,samples:2,scale:.5,beats:16,shutterSeconds:.008,range:[start,end]}),{flag:"wx"}).then(()=>run(process.execPath,[join(root,"scripts/render-motion.mjs"),p,join(out,name)])).then(()=>join(out,name,"scene.mp4"));};
 async function native(){
  const started=await post("/api/story-stage-export",{op:"start",project_id,expected_revision:saved.revision,fps:FPS,render_mode:"raster",resolution:"540p"});
  let result;for(let i=0;i<2400;i++){result=await post("/api/story-stage-export",{op:"status",id:started.id});if(result.state!=="working")break;await delay(150);}
  check(result?.state==="ready"&&result.frames===STAGE&&result.revision===saved.revision,"原生影棚导出失败："+JSON.stringify(result));
  const response=await fetch(base+"/api/story-stage-export/"+started.id+".mp4");check(response.ok,"影棚结果不可用");
  const path=join(out,"native-stage.mp4");await writeFile(path,Buffer.from(await response.arrayBuffer()),{flag:"wx"});return path;
 }
 const nativePromise=native();nativePromise.catch(()=>{});
 const intro=await canvas("intro",0,INTRO),outro=await canvas("outro",INTRO+STAGE,clock.totalFrames),body=await nativePromise;
 await verifyVideoOutput(intro,{width:WIDTH,height:HEIGHT,fps:FPS,frames:INTRO});await verifyVideoOutput(outro,{width:WIDTH,height:HEIGHT,fps:FPS,frames:INTRO});await verifyVideoOutput(body,{width:WIDTH,height:HEIGHT,fps:FPS,frames:STAGE});await verifyVideoOutput(svgClip,{width:288,height:162,fps:FPS,frames:INTRO});
 const sound=foley(),wav=join(out,"event-foley.wav");await writeFile(wav,sound.wav,{flag:"wx"});
 const c709=generatedSrgbToRec709Filter("bt709"),c601=generatedSrgbToRec709Filter("smpte170m");
 const filter="[0:v]"+c709+",setsar=1,setpts=PTS-STARTPTS[intro];[4:v]"+c601+",setsar=1,setpts=PTS-STARTPTS[svg];[intro][svg]overlay=x=W-w-22:y=181:shortest=1[a];[1:v]"+c601+",setsar=1,setpts=PTS-STARTPTS[b];[2:v]"+c709+",setsar=1,setpts=PTS-STARTPTS[c];[a][b][c]concat=n=3:v=1:a=0,fps=24,setpts=N/(24*TB),setsar=1,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709[v]";
 const target=join(out,"Forma-animation-baseline-V1.mp4");
 await run(mediaTool("ffmpeg"),["-nostdin","-v","error","-n","-i",intro,"-i",body,"-i",outro,"-i",wav,"-i",svgClip,"-filter_complex",filter,"-map","[v]","-map","3:a","-t",String(clock.totalFrames/FPS),"-r",String(FPS),"-fps_mode","cfr","-c:v","libx264","-crf","17","-threads","3","-pix_fmt","yuv420p","-colorspace","bt709","-color_trc","bt709","-color_primaries","bt709","-color_range","tv","-c:a","aac","-b:a","192k","-ar","48000","-movflags","+faststart",target]);
 const media=await verifyVideoOutput(target,{width:WIDTH,height:HEIGHT,fps:FPS,frames:clock.totalFrames});
 const streams=await probeStreams(target),video=streams.streams.find(s=>s.codec_type==="video");check(video.color_transfer==="bt709"&&video.color_space==="bt709"&&video.color_primaries==="bt709","色彩转换未通过");
 const frames=[INTRO-1,INTRO,INTRO+STAGE-1,INTRO+STAGE],pixelHandoff=[];
 for(const [i,f] of frames.entries()){
  const p=i<2?anchors.start:anchors.end,x0=p.x*WIDTH,y0=p.y*HEIGHT;
  const {stdout:b}=await run(mediaTool("ffmpeg"),["-v","error","-i",target,"-vf","select=eq(n\\,"+f+")","-frames:v","1","-pix_fmt","rgb24","-f","rawvideo","-"],{encoding:"buffer"});
  let sumX=0,sumY=0,n=0;
  for(let y=Math.max(0,Math.floor(y0-48));y<Math.min(HEIGHT,Math.ceil(y0+48));y++)for(let x=Math.max(0,Math.floor(x0-48));x<Math.min(WIDTH,Math.ceil(x0+48));x++){const off=(y*WIDTH+x)*3,R=b[off],G=b[off+1],B=b[off+2];if(R>130&&G>65&&R>1.15*G&&G>1.2*B){sumX+=x;sumY+=y;n++;}}
  check(n>30,"实际信号无法定位 "+f);const centroid=[sumX/n,sumY/n],error=Math.hypot(centroid[0]-x0,centroid[1]-y0);check(error<8,"实际投影不符 "+f+" "+error);pixelHandoff.push({frame:f,centroid,expected:[x0,y0],error,pixels:n});
 }
 for(const i of [0,2])check(Math.hypot(pixelHandoff[i].centroid[0]-pixelHandoff[i+1].centroid[0],pixelHandoff[i].centroid[1]-pixelHandoff[i+1].centroid[1])<8,"跨引擎像素位置不连续");
 const python=process.env.DIRECTOR_CINETIC_PYTHON??"python",upstream=join(root,"integrations/cinetic-studio/upstream/scripts");
 await run(python,[join(upstream,"tempo.py"),target,"--out",join(out,"pace.json"),"--tail","0"]);
 await run(python,[join(upstream,"review.py"),target,"--fps","24","--seconds","8","--size","960x540","--out",join(out,"review"),"--frame","0","47","48",String(impactFrame),"143","144","191","--radius","0","--web"]);
 const review=JSON.parse(await readFile(join(out,"review/report.json"),"utf8"));check(!review.errors.length,"Cinetic 技术验收未通过");
 const latest=await action("getStoryStage",{project_id});check(latest.revision===saved.revision,"冻结影棚修订改变");
 await json("evidence.json",{status:"passed",media,color:{matrix:video.color_space,transfer:video.color_transfer},stage_revision:saved.revision,svg:{frames:svg.stills.length,revision:ds.revision,exactSeek:true},contacts:{heldFrames:sampled.filter(s=>s.contact!==null).length,maxError:Math.max(...sampled.filter(s=>s.contact!==null).map(s=>s.contact)),impactFrame},handoff:pixelHandoff,cues:sound.cues,reviewErrors:review.errors,restored:true});
 console.log("PASS",JSON.stringify({media,impactFrame,pixelHandoff}));
}finally{await browser?.close();if(service.exitCode===null)service.kill();await stopped;}
