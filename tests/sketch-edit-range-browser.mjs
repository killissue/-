import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { directorCall } from "../scripts/lib/director-api.mjs";

const exec = promisify(execFile);
await mkdir("work", { recursive: true });
const fixture = await mkdtemp(resolve("work/sketch-edit-range-"));
const deliveries = resolve(fixture, "deliverables");
await mkdir(deliveries);
const port = process.env.DIRECTOR_RANGE_TEST_PORT ?? "18854";
const base = `http://127.0.0.1:${port}`;
const call = (name, args = {}) => directorCall(name, args, base);
const service = spawn(resolve("node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], {
  env: { ...process.env, DIRECTOR_PORT: port, DIRECTOR_DATA_DIR: resolve(fixture, "data"), DIRECTOR_DELIVERABLES_DIR: deliveries },
  stdio: ["ignore", "pipe", "pipe"],
});
const stopped = new Promise(done => service.once("close", done));
let logs = "", browser, page, passed = false;
service.stdout.on("data", chunk => { logs += chunk; });
service.stderr.on("data", chunk => { logs += chunk; });

try {
  for (let i = 0; i < 50; i++) {
    const health = await fetch(base + "/api/health", { signal: AbortSignal.timeout(500) }).then(res => res.json()).catch(() => null);
    if (health?.pid === service.pid) break;
    if (i === 49 || service.exitCode !== null) throw new Error(logs || "测试服务启动失败");
    await delay(200);
  }
  await fetch(base+"/api/backup",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(async r=>assert.ok(r.ok,await r.text()));
  const { id:project_id } = await call("createProject",{name:"编辑预留与导出验证",goal:"保持第 0 到 5 秒，添加第 8 到 9 秒",script:""});
  const sketch_id="range-draft";
  const oldShape={id:"oldrect",kind:"rect",name:"原矩形",x:10,y:10,w:20,h:20,rotation:0,fill:"#88aacc",stroke:"#000000",border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}};
  const original={title:"五秒预演",anchor:null,aspect:"wide",fps:30,frames:150,keyframes:[{id:"zero",frame:0,background:"#263B52",lockBackground:false,note:"",shapes:[oldShape]}]};
  const view=await call("applyDesignSpace",{project_id,expected_revision:0,operation:{kind:"sketch",sketch_id,sketch:original}});
  const first=await call("queueSketchRender",{project_id,sketch_id,design_revision:view.revision});
  await call("claimRun",{id:first.run_id,claimed_by:"test"});
  await call("startRun",{id:first.run_id});
  const png="iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAF0lEQVR4nGPUcI9gIAUwkaR6VAOtNAAAZloA2S8vG5kAAAAASUVORK5CYII=";
  await writeFile(resolve(deliveries,"before.png"),Buffer.from(png,"base64"));
  await call("addRunBatch",{run_id:first.run_id,note:"五秒旧批次",outputs:[{label:"旧画面",ref:"deliverables/before.png"}]});

  const launch=process.env.DIRECTOR_RANGE_BROWSER;
  browser=await chromium.launch(launch ? {executablePath:launch,args:["--no-sandbox"]} : {channel:"msedge",headless:true});
  page=await browser.newPage({viewport:{width:1440,height:990}});
  page.setDefaultTimeout(10000);
  const screenshot=async name=>{if(process.env.DIRECTOR_RANGE_PROOF) await page.screenshot({path:resolve(fixture,name+".png")});};
  await page.goto(base+`/?module=runs&run=${first.run_id}`);
  const review=page.getByTestId(`review-workspace-${first.run_id}`);
  const slider=review.getByRole("slider",{name:"审片播放头"});
  await slider.waitFor();
  assert.equal(await slider.getAttribute("aria-valuemax"),"149");
  await review.getByRole("button",{name:"增加 5 秒编辑空间"}).click();
  assert.equal(await slider.getAttribute("aria-valuemax"),"299");
  await review.getByRole("spinbutton",{name:`执行单${first.run_id}当前帧`}).fill("240");
  await review.getByText("编辑预留帧",{exact:true}).waitFor();
  await review.getByText("编辑预留空白帧",{exact:true}).waitFor();
  assert.ok(await review.getByRole("button",{name:"标注工具",exact:true}).isDisabled());
  await screenshot("review-extended");
  await review.getByRole("button",{name:"设计画布",exact:true}).click();

  const canvas=page.getByRole("region",{name:"关键帧草图"});
  const position=canvas.getByRole("spinbutton",{name:"编辑位置（秒）"});
  await position.waitFor();
  assert.equal(await position.inputValue(),"8");
  await canvas.getByText(/空白帧 ·/).waitFor();
  await canvas.getByText("可编辑到 10 秒 · 成片到 5 秒",{exact:true}).waitFor();
  assert.equal(await canvas.locator(".sketch-layer-list button").count(),0);
  await screenshot("empty-at-eight");
    await canvas.getByRole("button",{name:"插入元素",exact:true}).click();
  await canvas.getByRole("group",{name:"添加元素"}).getByRole("button",{name:"圆形",exact:true}).click();
  await canvas.getByRole("button",{name:"复制并延长片段",exact:true}).click();
  assert.equal(await position.inputValue(),"9");
  await canvas.getByRole("button",{name:"图层",exact:true}).click();
  const layer=canvas.locator(".sketch-layer-list").getByRole("button",{name:"圆形",exact:true});
  await layer.click();
  const x=canvas.getByRole("spinbutton",{name:"横向位置"});
  await x.fill("65");
  await x.press("Enter");
  await canvas.getByText("可编辑到 10 秒 · 成片到 9 秒",{exact:true}).waitFor();
  await screenshot("nine-second-draft");
  await canvas.getByRole("button",{name:"画布设置",exact:true}).click();
  await canvas.getByText("后台渲染",{exact:true}).click();
  await canvas.getByRole("button",{name:"提交草图预演任务",exact:true}).click();
  await canvas.getByText("草图预演任务已提交，等待 Codex 领取。",{exact:true}).waitFor();

  const { renders }=await call("listSketchRenders",{project_id,sketch_id});
  const second=renders.find(item=>item.run_id!==first.run_id);
  assert.ok(second);
  const state=(await call("listRuns",{run_id:second.run_id})).runs[0];
  const key=state.steps[0].key;
  const snapshot=await call("getSketchRenderRequest",{run_id:second.run_id,key});
  assert.equal(snapshot.sketch.frames,300);
  assert.deepEqual(snapshot.sketch.sections.map(({start,end})=>[start,end]),[[0,150],[240,270]]);
  assert.equal(snapshot.sketch.keyframes.at(-1).shapes[0].x,65);
  assert.equal(JSON.parse(state.task_pack_json).scenes[0].dur,270);
  assert.equal(JSON.parse((await call("listRuns",{run_id:first.run_id})).runs[0].task_pack_json).scenes[0].dur,150);
  assert.deepEqual((await call("getSketchRenderRequest",{run_id:first.run_id,key:first.key})).sketch,original);

  let render;
  if(process.env.DIRECTOR_RANGE_RENDER) {
    const options={env:{...process.env,DIRECTOR_URL:base,DIRECTOR_DELIVERABLES_DIR:deliveries},timeout:360000,maxBuffer:4_000_000};
    const out=await exec(process.execPath,["scripts/render-sketch.mjs",String(second.run_id),key],options);
    render=JSON.parse(out.stdout.trim().split("\n").at(-1));
    assert.equal(Number(render.probe.nb_read_frames),270);
    assert.equal(Number(render.probe.duration),9);
    const video=resolve(deliveries,render.ref.slice("deliverables/".length));
    const {stdout:rgb}=await exec(process.env.DIRECTOR_RANGE_FFMPEG ?? "ffmpeg",["-v","error","-i",video,"-vf",
      "select='eq(n,0)+eq(n,149)+eq(n,150)+eq(n,239)+eq(n,240)+eq(n,269)',scale=192:108","-vsync","0","-f","rawvideo","-pix_fmt","rgb24","-threads","1","pipe:1"],
      {encoding:"buffer",maxBuffer:4_000_000});
    const frameSize=192*108*3;
    assert.equal(rgb.length,6*frameSize);
    const left=[];
    for(let f=0;f<6;f++){
      let x=192;
      for(let i=0;i<frameSize;i+=3){
        const p=f*frameSize+i,r=rgb[p],g=rgb[p+1],b=rgb[p+2];
        if(Math.max(r,g,b)>100 && r+g+b>240) x=Math.min(x,(i/3)%192);
      }
      left.push(x);
    }
    assert.ok(left[0]===left[1] && left[0]<25,"前五秒保留原图形");
    assert.deepEqual(left.slice(2,4),[192,192],"五至八秒保持空白");
    assert.ok(left[4]<28 && left[5]>110 && left[5]<192,"第八秒进入新图形，并在第九秒前移动");
  }

  passed=true;
  console.log(JSON.stringify({passed,fixture,run_id:second.run_id,key,render}));
} finally {
  if (!passed && page) await page.screenshot({path:resolve(fixture,"failure.png")}).catch(()=>{});
  await browser?.close();
  if(service.exitCode===null) service.kill();
  await stopped;
  if(!passed) console.error(logs,fixture);
  else if(!process.env.DIRECTOR_RANGE_PROOF) await rm(fixture,{recursive:true,force:true});
}
