// Real workbench service + real FFmpeg clips. Ten minutes, 60 frozen shots.
// A deliberately small synthetic raster keeps the engineering test affordable.
import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {promisify} from "node:util";
import {createHash} from "node:crypto";
import {access,mkdir,readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {testDir} from "../scripts/lib/test-work.mjs";
import {runFfmpeg} from "../scripts/lib/video-output.mjs";
const home=testDir("long-revision"),deliverables=resolve(home,"deliverables"),url="http://127.0.0.1:18859";
await mkdir(deliverables);
const env={...process.env,DIRECTOR_PORT:"18859",DIRECTOR_URL:url,DIRECTOR_DATA_DIR:resolve(home,"data"),DIRECTOR_DELIVERABLES_DIR:deliverables};
const server=spawn(env.DIRECTOR_BUN||resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{env,stdio:"inherit"});
const call=async(action,args)=>{
 const reply=await fetch(url+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})}).then(r=>r.json());
 assert.ok(reply.ok,action+": "+reply.error);return reply.data;
};
const path=name=>resolve(deliverables,name);
const digest=async(name)=>createHash("sha256").update(await readFile(path(name))).digest("hex");
const clip=async(name,color)=>{
 await runFfmpeg(["-v","error","-f","lavfi","-i","color="+color+":s=64x64:r=24","-frames:v","240","-an","-c:v","libx264","-threads","1","-pix_fmt","yuv420p",path(name)]);
 return {ref:"deliverables/"+name,sha256:await digest(name)};
};
const assemble=async(spec)=>{
 const input=resolve(home,"spec.json");await writeFile(input,JSON.stringify(spec));
 const begin=performance.now();
 const {stdout}=await promisify(execFile)(process.execPath,["scripts/assemble-scenes.mjs",input],{env,timeout:120000,maxBuffer:4*1024*1024});
 return {...JSON.parse(stdout),elapsed_ms:Math.round(performance.now()-begin)};
};
const hashes=async name=>{
 const dest=resolve(home,name+".md5");
 await runFfmpeg(["-v","error","-i",path(name),"-map","0:v:0","-fps_mode","passthrough","-f","framemd5",dest]);
 return (await readFile(dest,"utf8")).split(/\r?\n/).filter(x=>/^0,/.test(x)).map(x=>x.split(",").at(-1).trim());
};
try{
 for(let i=0;i<200;i++){if(await fetch(url+"/api/health").then(r=>r.ok).catch(()=>false))break;assert.equal(server.exitCode,null);await new Promise(r=>setTimeout(r,100));}
 const {id:project_id}=await call("createProject",{name:"10 分钟组装压力测试",goal:"单镜返工",script:"测试"});
 await call("setProjectFps",{project_id,fps:24,reinterpret_existing:true});
 const ids=Array.from({length:60},(_,i)=>"s"+(i+1));
 for(const slug of ids)await call("upsertScene",{project_id,slug,title:slug,intent:"静音测试片段",dur_frames:240});
 // The actual frozen asset appears in non-adjacent scenes, not the single-
 // shot change below. This checks selection by identity rather than title.
 const assetScenes=["s8","s15","s22","s30","s45"];
 await writeFile(path("cup.json"),'{"asset":"fixture"}');
 const design=await call("getDesignSpace",{project_id});
 const planData={script_version:design.script_version,assets:[{id:"cup",name:"共享物件",kind:"prop",source_ref:"deliverables/cup.json",description:"技术测试",default_state:{x:0}}],
   shots:assetScenes.map((scene_id,i)=>({scene_id,actors:[{asset_id:"cup",entry:i===0?{mode:"explicit",state:{x:0},reason:"测试起点"}:{mode:"inherit"},keys:[]}]}))};
 await call("applyDesignSpace",{project_id,expected_revision:design.revision,actor:"ai",operation:{kind:"performance_plan",plan:planData}});
 const {id:run_id}=await call("createRun",{project_id});
 await call("claimRun",{id:run_id,claimed_by:"test"});await call("startRun",{id:run_id});
 const original=await clip("base.mp4","navy"),replacement=await clip("replacement.mp4","yellow");
 const base=await assemble({run_id,clips:Object.fromEntries(ids.map(id=>[id,original])),output:"deliverables/original.mp4"});
 assert.equal(base.media.frames,14400);
 const {batch_id}=await call("addRunBatch",{run_id,full_timeline:true,outputs:[{label:"原片",ref:"deliverables/original.mp4"}]});
 const {id:note}=await call("createAnnotation",{project_id,run_id,batch_id,output_label:"原片",address:"s12",kind:"change",text:"只换第十二镜",anchor:{frame:2650,x:.2,y:.3,output_ref:"deliverables/original.mp4",media_time:2650/24}});
 const plan=await call("getRunRevisionPlan",{run_id,annotation_ids:[note]});
 assert.equal(plan.revision_scope.mode,"local_candidate");assert.deepEqual(plan.revision_scope.affected,["s12"]);
 const revised=await assemble({run_id,base:{batch_id,ref:"deliverables/original.mp4"},replace:{s12:replacement},audio:"omit",output:"deliverables/revised.mp4"});
 assert.equal(revised.media.frames,14400);assert.equal(revised.scene_assembly.shots.filter(s=>s.reused).length,59);
 await call("addRunBatch",{run_id,full_timeline:true,outputs:[{label:"修订",ref:"deliverables/revised.mp4"}]});
 const [a,b]=await Promise.all([hashes("original.mp4"),hashes("revised.mp4")]);
 assert.equal(a.length,14400);assert.equal(b.length,a.length);
 let changed=0;
 for(let i=0;i<a.length;i++){const expected=i>=2640&&i<2880;assert.equal(a[i]!==b[i],expected,"unexpected frame "+i);if(expected)changed++;}
 console.log(JSON.stringify({scenes:60,seconds:600,changed,unchanged:a.length-changed,reused:59,base_ms:base.elapsed_ms,revision_ms:revised.elapsed_ms}));
 // Replace a shared asset only in its frozen appearances. Reject a wrong
 // fingerprint before producing an output; the prior registered batch remains usable.
 const assetPlan=await call("getRunRevisionPlan",{run_id,annotation_ids:[note],dependency_changes:{asset_ids:["cup"],contact_step_keys:[]}});
 const affected=assetPlan.revision_scope.affected;
 assert.deepEqual(affected,["s8","s12","s15","s22","s30","s45"]);
 const replacements=Object.fromEntries(affected.map(id=>[id,replacement]));
 const group={run_id,base:{batch_id,ref:"deliverables/original.mp4"},replace:replacements,audio:"omit",output:"deliverables/shared.mp4"};
 await assert.rejects(assemble({...group,replace:{...replacements,s15:{...replacement,sha256:"0".repeat(64)}}}),/片段内容已变/);
 await assert.rejects(access(path("shared.mp4")),{code:"ENOENT"});
 const groupResult=await assemble(group);
 assert.equal(groupResult.media.frames,14400);
 assert.equal(groupResult.scene_assembly.shots.filter(s=>s.reused).length,54);
 await call("addRunBatch",{run_id,full_timeline:true,outputs:[{label:"共享资产修订",ref:"deliverables/shared.mp4"}]});
 const c=await hashes("shared.mp4");
 let groupChanges=0;
 for(let i=0;i<a.length;i++){
   const expected=affected.includes(ids[Math.floor(i/240)]);
   assert.equal(a[i]!==c[i],expected,"unexpected shared asset frame "+i);
   if(expected)groupChanges++;
 }
 console.log(JSON.stringify({shared_asset_scenes:assetScenes,affected,changed:groupChanges,unchanged:a.length-groupChanges,reused:54,fault:"wrong SHA rejected; retry succeeded",elapsed_ms:groupResult.elapsed_ms}));
}finally{server.kill();}
