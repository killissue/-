// Run after npm run build; DIRECTOR_DEBUG_BROWSER selects an installed Chromium.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { mediaTool } from "../scripts/lib/media-tools.mjs";
import { testDir } from "../scripts/lib/test-work.mjs";

const runNode = promisify(execFile);
const root = resolve(import.meta.dirname, "..");
const fixture = testDir("capability-matching-e2e");
const port = process.env.DIRECTOR_TEST_PORT ?? "18757";
const base = "http://127.0.0.1:" + port;
const outputDir = join(fixture,"deliverables");
await mkdir(outputDir,{recursive:true});
const server = spawn(resolve(root,"node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{
  cwd:root, stdio:["ignore","pipe","pipe"], windowsHide:true,
  env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:join(fixture,"data"),DIRECTOR_DELIVERABLES_DIR:outputDir},
});
let logs = "", browser;
for (const stream of [server.stdout,server.stderr]) stream.on("data",chunk=>{logs += chunk;});
const cli = async (...args) => JSON.parse((await runNode(process.execPath,["scripts/director.mjs",...args],{
  cwd:root,env:{...process.env,DIRECTOR_URL:base},
})).stdout);
const call = (action,args) => cli("call",action,"--json",JSON.stringify(args));
try {
  let health;
  for (let i=0;i<80&&!health;i++) {
    health = await fetch(base+"/api/health").then(r=>r.ok?r.json():null).catch(()=>null);
    if (!health) await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(health,logs);
  assert.equal(health.database,join(fixture,"data","app.db"));
  const guides=await call("listGuides",{query:"animation"});
  assert.ok(guides.guides.length);
  const video=join(outputDir,"local-check.mp4");
  await runNode(mediaTool("ffmpeg",root),["-v","error","-f","lavfi","-i","color=c=blue:s=64x64:r=10:d=0.3","-c:v","libx264",video]);
  const localVideo=await fetch(base+"/deliverables/local-check.mp4");
  assert.equal(localVideo.status,200);
  assert.deepEqual(Buffer.from(await localVideo.arrayBuffer()),await readFile(video));
  const reg = async slug => call("upsertCapability",JSON.parse(await readFile(resolve(root,"scripts/capabilities",slug+".json"),"utf8")));
  await reg("forma-svg");
  await reg("forma-3d");
  const brief = "三维木箱落地扬尘，上方保留二维字幕";
  const {id:project_id} = await call("createProject",{name:brief,goal:brief,script:"木箱落地。"});
  await call("upsertScene",{project_id,slug:"shot",title:brief,intent:brief,dur_frames:48});
  const {id:run_id} = await call("createRun",{project_id});
  const query = {needs:[
    {key:"crate",subject:"木箱",effect:"spatial-geometry",dimension:"3d",mode:"authored",outcome:"保留厚度",output:"glb"},
    {key:"dust",subject:"着地处",effect:"dust-emission",dimension:"3d",mode:"authored",outcome:"接触后扬尘"},
    {key:"caption",subject:"字幕",effect:"caption-overlay",dimension:"2d",mode:"authored",outcome:"交付独立字幕叠层",output:"svg",inputs:["caption-text"]},
  ]};
  const match = await call("matchCapabilityNeeds",query);
  const [model,dust,caption] = match.results;
  assert.equal(model.candidates[0].slug,"forma-3d");
  assert.deepEqual(model.candidates[0].missing_inputs,["forma-script"]);
  // Bundled 2D dust routes cannot satisfy the requested 3D effect.
  assert.equal(dust.gap,"incompatible");
  assert.deepEqual(dust.candidates,[]);
  const route = caption.candidates[0];
  assert.equal(route.slug,"forma-svg");
  const key="caption";
  await call("planRunSteps",{run_id,steps:[{key,title:"试做 SVG 字幕叠层",capability_plan:{
    scene_id:"shot",query,choices:[{need:"caption",slug:route.slug,route:route.contract.id,version:route.version,reason:"需要独立矢量字幕"}],
  }}]});
  const context = () => cli("context","--run",String(run_id),"--scene","shot");
  assert.equal((await context()).capability_matching.goals[0].choices[0].usage,null);
  await call("claimRun",{id:run_id,claimed_by:"capability-e2e"});
  await call("startRun",{id:run_id});
  await call("updateRunStep",{run_id,key,status:"running",note:"只试做独立字幕，不执行主体几何与灰尘"});
  const file = "caption-proof.svg";
  await writeFile(join(outputDir,file),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270"><text x="24" y="42" fill="white" font-size="24">木箱落地</text></svg>');
  const exe = process.env.DIRECTOR_DEBUG_BROWSER;
  browser = await chromium.launch(exe ? {executablePath:exe,headless:true} : {channel:"msedge",headless:true});
  const page = await browser.newPage();
  const response = await page.goto(base+"/deliverables/"+file);
  assert.equal(response.status(),200);
  assert.match(response.headers()["content-type"],/image\/svg\+xml/);
  assert.equal(await page.locator("text").textContent(),"木箱落地");
  assert.ok(await page.locator("text").evaluate(element=>element.getBBox().width)>0);
  await call("recordRunStepCapability",{run_id,key,slug:route.slug,change:{kind:"use",evidence:"deliverables/"+file}});
  const used=(await context()).capability_matching.goals[0];
  assert.equal(used.choices[0].usage.evidence,"deliverables/"+file);
  assert.equal(used.choices.length,1);
  assert.equal(used.results[1].gap,"incompatible");
  console.log("PASS: CLI → SQLite match and frozen context → rendered SVG overlay → explicit recorded evidence. 3D crate and dust were not rendered.");
} finally {
  await browser?.close();
  if(server.exitCode===null&&server.signalCode===null){
    const stopped=new Promise(resolve=>server.once("close",resolve));
    server.kill();
    await stopped;
  }
}
