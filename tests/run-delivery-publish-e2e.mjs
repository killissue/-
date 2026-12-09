// Real local HTTP, FFmpeg and an isolated database. No project data is used.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { runFfmpeg } from "../scripts/lib/video-output.mjs";

const tmp = await mkdtemp(join(tmpdir(), "director-gate-"));
const media = join(tmp, "media");
const listener = createServer();
await new Promise(resolve => listener.listen(0,"127.0.0.1",resolve));
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const child = spawn(process.env.BUN_BIN || "bun", ["runtime/server.ts"], {
  cwd: new URL("..", import.meta.url), stdio: "inherit",
  env: { ...process.env, DIRECTOR_DATA_DIR: join(tmp,"data"), DIRECTOR_DELIVERABLES_DIR: media, DIRECTOR_PORT: String(port), DIRECTOR_URL: origin },
});
const finished = once(child,"exit");
let browser;
try {
  await mkdir(media);
  const make = (file, fps, frames) => runFfmpeg(["-nostdin","-v","error","-f","lavfi","-i",`color=black:s=160x90:r=${fps}`,"-frames:v",String(frames),"-c:v","libx264",join(media,file)]);
  await make("short.mp4",30,11); await make("ok.mp4",60,24);
  let health;
  for (let i=0;i<40;i++) {
    health=await fetch(origin+"/api/health").catch(()=>null);
    if (health?.ok) break;
    await delay(150);
  }
  assert.ok(health?.ok,"isolated workbench is ready");
  const post=async (path,args) => {
    const response=await fetch(origin+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(args)});
    const result=await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error);
    return result.data;
  };
  const call=(action,args)=>post("/api/actions",{action,args});
  const {id:project_id}=await call("createProject",{name:"frame gate fixture",goal:"frame gate",script:""});
  await call("upsertScene",{project_id,slug:"one",title:"one",dur_frames:12,intent:"核验冻结帧数",style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]});
  const {id:run_id}=await call("createRun",{project_id});
  await call("claimRun",{id:run_id,claimed_by:"fixture"}); await call("startRun",{id:run_id});
  const short=[{label:"11 frames",ref:"deliverables/short.mp4"}];
  const exact=[{label:"24 frames at 60 fps",ref:"deliverables/ok.mp4"}];
  const publish=outputs=>post("/api/publish-verified-video",{batch:{run_id,full_timeline:true,outputs}});
  await assert.rejects(publish(short),/实测 11 帧/);
  const raw=await call("addRunBatch",{run_id,full_timeline:true,outputs:short});
  const close=outputs=>call("completeRun",{id:run_id,summary:"fixture",outputs,check_results:[]});
  await assert.rejects(close(short),/实测 11 帧/);
  await assert.rejects(call("acceptRunBatch",{run_id,batch_id:raw.batch_id}),/实测 11 帧/);
  if (process.env.DIRECTOR_CHROMIUM) {
    const { chromium } = await import("playwright");
    browser = await chromium.launch({ executablePath: process.env.DIRECTOR_CHROMIUM, args: ["--no-sandbox"] });
    const page = await browser.newPage();
    await page.goto(origin + `/?module=runs&project=${project_id}&run=${run_id}`);
    await page.getByRole("button",{name:"执行控制",exact:true}).click();
    const controls=page.getByRole("dialog",{name:"执行控制"});
    await controls.getByRole("button",{name:"交付与管理",exact:true}).click();
    await controls.getByText("移交给另一位执行者",{exact:true}).click();
    await controls.getByRole("textbox",{name:"新执行者"}).fill("B");
    await controls.getByRole("textbox",{name:"移交理由"}).fill("前一位已停工，接手续做");
    const [response]=await Promise.all([
      page.waitForResponse(x=>x.url().endsWith("/actions") && x.request().postDataJSON()?.action==="handoffRun"),
      controls.getByRole("button",{name:"确认移交"}).click(),
    ]);
    assert.equal((await response.json()).data?.claimed_by,"B");
    assert.equal((await call("listRuns",{run_id})).runs[0].claimed_by,"B");
    console.log("PASS: handoff from the real execution controls");
  }
  const good=await publish(exact);
  await close(exact);
  await call("acceptRunBatch",{run_id,batch_id:good.batch_id});
  console.log("PASS: 11/12 frame publication rejected, raw short batch cannot close or be accepted, exact 60 fps version rejoins the workflow");
} finally {
  await browser?.close();
  child.kill();
  await finished.catch(()=>{});
  await rm(tmp,{recursive:true,force:true});
}
