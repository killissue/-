// Real HTTP/CLI verification. The same saved frame has numeric evidence and a
// genuine PNG, rather than returning the authored keyframe document as a proxy.
import assert from "node:assert/strict";
import {execFile,spawn} from "node:child_process";
import {writeFile,readFile,rm,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {promisify} from "node:util";
import {setTimeout as delay} from "node:timers/promises";
import {testDir} from "../scripts/lib/test-work.mjs";

const fixture=testDir("sketch-inspection-cli"),port=process.env.DIRECTOR_INSPECTION_TEST_PORT??"18896",base="http://127.0.0.1:"+port;
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const env={...process.env,DIRECTOR_URL:base,...(process.env.DIRECTOR_TEST_BROWSER?{DIRECTOR_DEBUG_BROWSER:process.env.DIRECTOR_TEST_BROWSER}:{})};
await mkdir(resolve(fixture,"deliverables"));
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},stdio:["ignore","pipe","pipe"]});
const stopped=new Promise(done=>service.once("close",done)),captured=new Set(),exec=promisify(execFile);let logs="";
service.on("error",e=>logs+=e.message);for(const out of [service.stdout,service.stderr])out.on("data",chunk=>logs=(logs+chunk).slice(-5000));
async function call(action,args){
 const r=await fetch(base+"/actions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,args}),signal:AbortSignal.timeout(7000)});
 const j=await r.json();assert.ok(r.ok&&j.ok,j.error);return j.data;
}
try{
 for(let attempt=0;;attempt++){
  const h=await fetch(base+"/api/health",{signal:AbortSignal.timeout(700)}).then(r=>r.json()).catch(()=>null);
  if(h?.pid===service.pid&&service.pid)break;
  if(attempt>=100||!service.pid||service.exitCode!==null)throw Error("隔离服务未启动\n"+logs);
  await delay(150);
 }
 const {id}=await call("createProject",{goal:"测量脚本中间帧"});
 const empty=JSON.parse((await exec(process.execPath,["scripts/director.mjs","operate","--project",String(id),"--target","canvas","--preview"],{env,timeout:90000,maxBuffer:2_000_000})).stdout);
 assert.equal(empty.preview.ready,false);assert.equal(empty.preview.issues[0].code,"choose_sketch");
 const rect={id:"box",kind:"rect",name:"色块",x:10,y:10,w:40,h:40,rotation:0,fill:"#ffffff",stroke:"#202633",
  border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}};
 const edit={kind:"put_sketch",expected_revision:0,expected_sketch_revision:null,sketch_id:"draft",sketch:{
  title:"可测量的淡入",anchor:null,aspect:"wide",fps:30,frames:60,keyframes:[{id:"frame-0",frame:0,background:"#000000",lockBackground:false,note:"",shapes:[rect]}],
  motion_scripts:[{id:"fade",anchor_id:"frame-0",targets:["box"],effect:"fade",params:{curve:0,start:0,gap:0,duration:30,direction:"forward",on:true}}]
 }};
 const file=resolve(fixture,"edit.json");await writeFile(file,JSON.stringify(edit));
 const cmd=async(...flags)=>JSON.parse((await exec(process.execPath,["scripts/director.mjs","operate","--project",String(id),"--target","canvas","--sketch","draft",...flags],{env,timeout:90000,maxBuffer:2_000_000})).stdout);
 const out=await cmd("--apply",file,"--preview","--frame","15");
 assert.equal(out.applied,true);assert.equal(out.revision,1);assert.equal(out.state,undefined);
 assert.equal(out.inspection.frame,15);assert.equal(out.preview.ready,true,JSON.stringify(out.preview));assert.equal(out.preview.frame,15);
 assert.ok(out.inspection.measure.elements[0].opacity>0&&out.inspection.measure.elements[0].opacity<100);
 const folder=resolve(out.preview.preview,"..");captured.add(folder);
 const png=await readFile(out.preview.preview);
 assert.equal(png.subarray(0,8).toString("hex"),"89504e470d0a1a0a");assert.ok(png.length>1000);
 const receipt=JSON.parse(await readFile(out.preview.receipt,"utf8"));assert.deepEqual(receipt.inspection,out.inspection);
 const byTime=await cmd("--inspect","--time","0.5");assert.deepEqual(byTime.inspection,out.inspection);assert.equal(byTime.state,undefined);assert.equal(byTime.preview,undefined);
 const fallback=JSON.parse((await exec(process.execPath,["scripts/director.mjs","operate","--project",String(id),"--target","canvas","--sketch","draft","--preview","--frame","15"],
   {env:{...env,DIRECTOR_DEBUG_BROWSER:resolve(fixture,"absent-browser")},timeout:90000,maxBuffer:2_000_000})).stdout);
 assert.deepEqual(fallback.inspection,out.inspection);
 assert.equal(fallback.preview.ready,true,JSON.stringify(fallback.preview));
 assert.equal(fallback.preview.format,"svg");assert.equal(fallback.preview.rasterized,false);
 captured.add(resolve(fallback.preview.preview,".."));
 const svg=await readFile(fallback.preview.preview,"utf8");
 const original=await fetch(base+"/api/frame-preview",{method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({source:{kind:"sketch",project_id:id,sketch_id:"draft",revision:1},at:{frame:15}})}).then(r=>r.json());
 assert.equal(svg,Buffer.from(original.data.stills[0].image.split(",")[1],"base64").toString("utf8"));
 console.log(JSON.stringify({passed:true,png_bytes:png.length,svg_bytes:Buffer.byteLength(svg),frame:byTime.inspection.frame,opacity:byTime.inspection.measure.elements[0].opacity,revision:byTime.revision}));
}finally{
 if(service.exitCode===null)service.kill();await stopped;
 for(const folder of captured)await rm(folder,{recursive:true,force:true});
}
