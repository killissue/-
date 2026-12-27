import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {mkdir,readFile,rm,copyFile} from "node:fs/promises";
import {resolve} from "node:path";
import {promisify} from "node:util";
import {testDir} from "../scripts/lib/test-work.mjs";
const fixture=testDir("story-diagnostic-passes"),port=process.env.DIRECTOR_STORY_DIAGNOSTIC_PORT??"18897",base="http://127.0.0.1:"+port;
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
await mkdir(resolve(fixture,"deliverables"));
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(fixture,"deliverables")},stdio:["ignore","pipe","pipe"]});
let logs="";for(const stream of [service.stdout,service.stderr])stream.on("data",d=>logs=(logs+d).slice(-5000));
const stopped=new Promise(r=>service.once("close",r)),exec=promisify(execFile),dirs=new Set();
const env={...process.env,DIRECTOR_URL:base};
async function call(action,args){const r=await fetch(base+"/actions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,args})});const j=await r.json();assert.ok(r.ok&&j.ok,j.error);return j.data;}
try{
 for(let i=0;;i++){const h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(h?.pid===service.pid)break;if(i>100||service.exitCode!==null)throw Error(logs);await new Promise(r=>setTimeout(r,150));}
 const {id:project_id}=await call("createProject",{goal:"影棚诊断：灰模、线框和正常材质同机位",script:"一镜"});
 const create=await call("operateCreativeDraft",{project_id,target:"studio",intent:"apply",edit:{kind:"build_environment",expected_revision:0,preset:"street",title:"黄昏街口",lighting:"dusk"}});
 const stage=await call("operateCreativeDraft",{project_id,target:"studio",intent:"apply",edit:{kind:"patch_stage",expected_revision:create.revision,operations:[{kind:"add_object",object:{id:"actor",name:"行人",kind:"actor",position:[0,0,2],rotation:[0,0,0],scale:[1,1,1],color:"#c8ac91",gesture:"idle",keys:[{time:1,position:[0,0,2],rotation:[0,0,0],gesture:"wave"}]}}]}});
 let baseline;
 const render=async(pass)=>{
  const {stdout}=await exec(process.execPath,["scripts/director.mjs","operate","--project",String(project_id),"--target","studio","--preview","--time","1.5","--pass",pass],{env,timeout:90000,maxBuffer:2_000_000});
  const result=JSON.parse(stdout);assert.equal(result.preview?.ready,true,JSON.stringify(result.preview));assert.equal(result.preview.diagnostic_pass,pass);assert.equal(result.revision,stage.revision);
  const anchors=result.preview.anchors;
  assert.ok(anchors.some(a=>a.id==="actor:actor"&&a.state==="wave"));
  assert.ok(anchors.some(a=>a.id==="joint:actor:rightHand"));
  baseline??=anchors;
  assert.deepEqual(anchors,baseline);
  const path=resolve(result.preview.preview);dirs.add(resolve(path,".."));const png=await readFile(path);assert.equal(png.readUInt32BE(16),960);assert.equal(png.readUInt32BE(20),540);
  if(process.env.DIRECTOR_DIAGNOSTIC_PROOF_DIR){await mkdir(process.env.DIRECTOR_DIAGNOSTIC_PROOF_DIR,{recursive:true});await copyFile(path,resolve(process.env.DIRECTOR_DIAGNOSTIC_PROOF_DIR,pass+".png"));}
  return png;
 };
 const [beauty,clay,wire]=[await render("beauty"),await render("clay"),await render("wire")];
 assert.notDeepEqual(beauty,clay);assert.notDeepEqual(clay,wire);assert.notDeepEqual(wire,beauty);
 assert.deepEqual(await render("beauty"),beauty,"diagnostic previews cannot perturb normal rendering");
 const current=await call("operateCreativeDraft",{project_id,target:"studio",intent:"read"});
 assert.equal(current.revision,stage.revision);assert.equal(current.state.stage.objects.find(o=>o.id==="actor").color,"#c8ac91");
 console.log("PASS: beauty/clay/wire distinct, beauty repeat identical, same stage revision and material");
}finally{if(service.exitCode===null)service.kill();await stopped;for(const dir of dirs)await rm(dir,{recursive:true,force:true});}
