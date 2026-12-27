import assert from "node:assert/strict";
import {spawn,spawnSync,execFileSync} from "node:child_process";
import {once} from "node:events";
import {mkdirSync,writeFileSync,readFileSync,existsSync,copyFileSync,cpSync,mkdtempSync,rmSync} from "node:fs";
import {join,resolve,dirname} from "node:path";
import {createHash} from "node:crypto";
import {mediaTool} from "../scripts/lib/media-tools.mjs";
import {testDir} from "../scripts/lib/test-work.mjs";

// Original geometric image sequence. Only the movement law changes between
// the two takes; no external images, clips, music, or software effects.
const W=480,H=270,FPS=30,FRAMES=90;
function renderSynthetic(path,smooth){
  const pixels=Buffer.alloc(W*H*3*FRAMES);
  for(let f=0;f<FRAMES;f++){
    const t=f/FPS,p=Math.max(0,Math.min(1,(t-.38)/2.16)),u=smooth?p*p*(3-2*p):(t<1.5?0:1);
    const cx=112+(W-224)*u,cy=H/2;
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const i=(f*W*H+y*W+x)*3;
      const haze=Math.max(0,1-Math.hypot((x-W/2)/W,(y-H/2)/H)*2);
      let r=12+6*haze,g=22+13*haze,b=34+20*haze;
      const grid=(x%24===0||y%24===0)?1:0;
      r+=grid*5;g+=grid*5;b+=grid*7;
      const isLine=Math.abs(y-cy)<1.2&&x>110&&x<370;
      if(isLine){r=44;g=71;b=92;}
      for(const sx of [112,W-112]){
        const d=Math.hypot(x-sx,y-cy);
        if(Math.abs(d-66)<1.2||Math.abs(d-71)<.65){r=62;g=102;b=122;}
        else if(d<65){r+=3;g+=7;b+=9;}
      }
      const d=Math.hypot(x-cx,y-cy),glow=Math.exp(-Math.pow(Math.max(0,d-59)/7,2));
      r+=125*glow;g+=78*glow;b+=30*glow;
      if(d<58){
        const shade=.72+.28*(1-(y-(cy-58))/116);
        r=255*shade;g=174*shade;b=82*shade;
        const inset=Math.abs(d-50)<1.2;
        if(inset){r=255;g=215;b=141;}
        const tick=Math.abs(x-cx)<.8||Math.abs(y-cy)<.8;
        if(tick&&d<42){r+=12;g+=15;b+=12;}
      }
      pixels[i]=Math.max(0,Math.min(255,r));pixels[i+1]=Math.max(0,Math.min(255,g));pixels[i+2]=Math.max(0,Math.min(255,b));
    }
  }
  execFileSync(mediaTool("ffmpeg"),["-v","error","-nostdin","-f","rawvideo","-pix_fmt","rgb24","-s",W+"x"+H,"-framerate",String(FPS),"-i","pipe:0",
    "-frames:v",String(FRAMES),"-an","-c:v","libx264","-threads","2","-pix_fmt","yuv420p","-n",path],{input:pixels,maxBuffer:1024*1024});
}
const dir=testDir("cinetic-review"),out=join(dir,"deliverables"),port=process.env.DIRECTOR_CINETIC_TEST_PORT??"19027",url="http://127.0.0.1:"+port;
mkdirSync(out);
const env={...process.env,DIRECTOR_URL:url,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:dir,DIRECTOR_DELIVERABLES_DIR:out};
const server=spawn((process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):resolve("node_modules/.bin/bun")),["runtime/server.ts"],{env,stdio:"ignore"});
const original=join(out,"cinetic-original.mp4"),candidate=join(dir,"cinetic-candidate.mp4"),outputs=[];
const digest=path=>createHash("sha256").update(readFileSync(path)).digest("hex");
const cli=(args,extraEnv={},code=0)=>{
  const result=spawnSync(process.execPath,["scripts/scene-review.mjs",...args],{env:{...env,...extraEnv},encoding:"utf8",timeout:180000,maxBuffer:8*1024*1024});
  assert.equal(result.status,code,result.stderr+"\n"+result.stdout.slice(-1600));
  assert.ok(result.stdout.trim(),result.stderr);return JSON.parse(result.stdout);
};
try{
  let ready=false;
  for(let i=0;i<120;i++){
    if((await fetch(url+"/api/health").then(r=>r.json()).catch(()=>null))?.pid===server.pid){ready=true;break;}
    await new Promise(r=>setTimeout(r,150));
  }
  assert.ok(ready);
  const call=async(action,args)=>{
    const r=await fetch(url+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})}).then(r=>r.json());
    if(!r.ok)throw Error(action+": "+r.error);return r.data;
  };
  const {id:project_id}=await call("createProject",{goal:"信号交接：单一对象跨空间连续可读",script:"信号从左端到右端，两个端点保持不变。"});
  await call("upsertScene",{project_id,slug:"signal",title:"信号交接",intent:"静音观察同一对象的位移与归属",dur_frames:FRAMES});
  const {id:run_id}=await call("createRun",{project_id});
  await call("claimRun",{id:run_id,claimed_by:"cinetic-proof"});await call("startRun",{id:run_id});
  renderSynthetic(original,false);renderSynthetic(candidate,true);
  const hash=[digest(original),digest(candidate)];
  const {batch_id}=await call("addRunBatch",{run_id,outputs:[{label:"原创对照原案",ref:"deliverables/cinetic-original.mp4"}],full_timeline:true});
  const before=(await call("listRuns",{run_id})).runs[0];
  const args=["--run",String(run_id),"--scene","signal","--before",batch_id,"--candidate",candidate,"--from","0","--to","3"];
  // Optional mode does not auto-register; plain comparison is still produced.
  const missing=cli([...args,"--cinetic"],{},1);
  outputs.push(dirname(missing.manifest));
  assert.equal(missing.cinetic.status,"unavailable");assert.ok(existsSync(missing.preview));assert.ok(existsSync(missing.cinetic.receipt));
  const record=JSON.parse(readFileSync("scripts/capabilities/cinetic-review.json","utf8"));
  await call("upsertCapability",record);
  const broken=cli([...args,"--cinetic"],{DIRECTOR_CINETIC_PYTHON:join(dir,"does-not-exist")},1);
  outputs.push(dirname(broken.manifest));
  assert.equal(broken.cinetic.status,"failed");assert.match(broken.cinetic.error,/PYTHON/);assert.ok(existsSync(broken.preview));
  const result=cli([...args,"--cinetic"]);outputs.push(dirname(result.manifest));
  assert.equal(result.cinetic.status,"complete",JSON.stringify(result.cinetic.error));
  assert.equal(result.cinetic.run,run_id);assert.equal(result.cinetic.scene,"signal");
  assert.equal(result.cinetic.inputs.original.sha256,hash[0]);assert.equal(result.cinetic.inputs.candidate.sha256,hash[1]);
  assert.deepEqual(result.cinetic.contracts.map(c=>c.route),["pace","export"]);
  assert.equal(result.cinetic.reviews.length,2);
  assert.ok(result.cinetic.reviews.every(r=>r.frames===FRAMES&&!r.errors.length&&existsSync(r.overview)));
  const [a,b]=JSON.parse(readFileSync(result.cinetic.pace.path,"utf8"));
  assert.equal(a.frames,FRAMES);assert.equal(b.frames,FRAMES);
  assert.ok(a.strongest.peak_area>b.strongest.peak_area,"原案跳切的变化峰值应大于连续位移");
  const after=(await call("listRuns",{run_id})).runs[0];
  assert.deepEqual(after.batches,before.batches);assert.deepEqual(after.checks,before.checks);
  assert.equal(after.status,before.status);assert.equal(result.cinetic.published,false);
  assert.deepEqual([digest(original),digest(candidate)],hash);
  // A separate frozen shot after a one-second intro, supplied as an explicitly
  // registered fragment, must use local zero instead of seeking one second in.
  const second=(await call("createProject",{goal:"独立时钟回归"})).id;
  await call("upsertScene",{project_id:second,slug:"intro",title:"片头",intent:"引入",dur_frames:FPS});
  await call("upsertScene",{project_id:second,slug:"signal",title:"信号交接",intent:"独立场景时钟",dur_frames:FRAMES});
  const secondRun=(await call("createRun",{project_id:second})).id;
  await call("claimRun",{id:secondRun,claimed_by:"cinetic-proof"});await call("startRun",{id:secondRun});
  const partial=(await call("addRunBatch",{run_id:secondRun,outputs:[{label:"单场原案",ref:"deliverables/cinetic-original.mp4"}],covers:["signal"]})).batch_id;
  const scoped=cli(["--run",String(secondRun),"--scene","signal","--before",partial,"--candidate",candidate,"--from","1","--to","4","--cinetic"]);
  outputs.push(dirname(scoped.manifest));
  assert.equal(scoped.cinetic.status,"complete");
  assert.deepEqual(scoped.cinetic.span,{from:1,to:4,fps:FPS,frames:FRAMES,timebase:"全片"});
  assert.deepEqual(JSON.parse(readFileSync(scoped.cinetic.pace.path,"utf8")),[a,b]);
  if(process.env.DIRECTOR_CINETIC_KEEP_PROOF==="1"){
    const proofDir=mkdtempSync(resolve("work/cinetic-proof-"));
    copyFileSync(original,join(proofDir,"original.mp4"));copyFileSync(candidate,join(proofDir,"candidate.mp4"));
    copyFileSync(result.preview,join(proofDir,"comparison.mp4"));
    cpSync(dirname(result.cinetic.receipt),join(proofDir,"cinetic"),{recursive:true});
    // Preserve the exact original receipt and its digest links. Paths identify
    // the isolated run; the copied evidence hash/relative locations are explicit.
    copyFileSync(result.manifest,join(proofDir,"local.json"));
    writeFileSync(join(proofDir,"evidence-index.json"),JSON.stringify({run:run_id,scene:"signal",original:hash[0],candidate:hash[1],
      comparison:digest(join(proofDir,"comparison.mp4")),receipt:digest(join(proofDir,"cinetic/receipt.json")),
      source:"Original procedural 3s geometry at 30 fps; the sole variable is the movement law.",
      registration:"Isolated test capability registry; no production changes.",files:["original.mp4","candidate.mp4","comparison.mp4","local.json","cinetic/receipt.json","cinetic/pace.json"]},null,2));
    console.log("PROOF "+proofDir);
  }
  console.log(JSON.stringify({status:"PASS",original_peak:a.strongest.peak_area,candidate_peak:b.strongest.peak_area,
    original_quiet:a.quiet_runs,candidate_quiet:b.quiet_runs,frames:FRAMES,capabilities:result.cinetic.contracts}));
}finally{
  if(server.exitCode===null){const done=once(server,"close");server.kill();await done;}
  for(const folder of outputs)rmSync(folder,{recursive:true,force:true});
}
