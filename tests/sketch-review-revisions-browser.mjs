import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { directorCall } from "../scripts/67js.mjs";

await mkdir("work", { recursive: true });
const fixture = await mkdtemp(resolve("work/sketch-review-revisions-"));
const deliveries = resolve(fixture, "deliverables");
await mkdir(deliveries);
const port = process.env.DIRECTOR_SNAPSHOT_PORT ?? "18855";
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
  const { id: project_id } = await call("createProject", { name:"草图审片版本验证", goal:"查看旧版不会修改当前草稿", script:"" });
  const sketch_id = "version-test";
  const shape = { id:"rect",kind:"rect",name:"原矩形",x:10,y:10,w:20,h:20,rotation:0,fill:"#88aacc",stroke:"#000000",border:false,
    shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false} };
  const sketch = (title, x) => ({
    title,anchor:null,aspect:"wide",fps:30,frames:150,
    keyframes:[{ id:"zero",frame:0,background:"#263B52",lockBackground:false,note:"",shapes:[{...shape,x}] }],
  });
  const save = (expected_revision, doc) => call("applyDesignSpace", {
    project_id, expected_revision, operation:{kind:"sketch",sketch_id,sketch:doc},
  });
  const old = sketch("旧版矩形", 10);
  const first = await save(0, old);
  const queued = await call("queueSketchRender", { project_id, sketch_id, design_revision:first.revision });
  await call("claimRun", { id:queued.run_id, claimed_by:"test" });
  await call("startRun", { id:queued.run_id });
  const img = "iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAF0lEQVR4nGPUcI9gIAUwkaR6VAOtNAAAZloA2S8vG5kAAAAASUVORK5CYII=";
  await writeFile(resolve(deliveries, "frozen.png"), Buffer.from(img, "base64"));
  await call("addRunBatch", { run_id:queued.run_id, note:"冻结 v1", outputs:[{label:"旧画面",ref:"deliverables/frozen.png"}] });
  const second = await save(first.revision, sketch("中间版本", 32));
  const latest = await save(second.revision, sketch("当前草稿矩形", 46));

  const launch = process.env.DIRECTOR_SNAPSHOT_BROWSER;
  browser = await chromium.launch(launch ? { executablePath:launch, args:["--no-sandbox"] } : { channel:"msedge", headless:true });
  page = await browser.newPage({ viewport:{width:1440,height:990} });
  page.setDefaultTimeout(10000);
  const screenshot = async name => {
    if (process.env.DIRECTOR_SNAPSHOT_PROOF) await page.screenshot({ path:resolve(fixture,name+".png") });
  };
  await page.goto(base+`/?module=runs&run=${queued.run_id}`);
  const review = page.getByTestId(`review-workspace-${queued.run_id}`);
  await review.getByRole("button", { name:"设计画布", exact:true }).click();
  const versions = page.getByRole("region", {name:"审片与草稿版本"});
  await versions.getByText("当前审片 v1",{exact:true}).waitFor();
  await versions.getByText("当前草稿 v3",{exact:true}).waitFor();
  assert.equal(await page.getByRole("region",{name:"关键帧草图"}).count(), 0);
  await screenshot("choose-versions");

  await versions.getByRole("button",{name:"查看 v1（只读）",exact:true}).click();
  const frozen = page.getByRole("region",{name:"冻结草图预览"});
  await frozen.getByRole("heading", {name:"旧版矩形 · v1"}).waitFor();
  const playback = frozen.getByRole("slider",{name:"草图播放进度"});
  await playback.waitFor();
  await playback.focus();
  await playback.press("ArrowRight");
  assert.equal(await playback.inputValue(),"1");
  assert.equal(await page.getByRole("button",{name:"保存草图",exact:true}).count(),0);
  assert.equal(await page.getByRole("button",{name:"交给 AI 渲染",exact:true}).count(),0);
  const afterView = await call("getDesignSpace",{project_id});
  assert.equal(afterView.revision,latest.revision);
  await screenshot("review-frozen");

  await versions.getByRole("button",{name:"继续编辑 v3",exact:true}).click();
  const draft = page.getByRole("region",{name:"关键帧草图"});
  const title = draft.getByRole("textbox",{name:"草图名称"});
  assert.equal(await title.inputValue(),"当前草稿矩形");
  await title.fill("来自新版草稿的编辑");
  await title.press("Tab");
  await draft.getByRole("button",{name:"保存草图",exact:true}).click();
  await versions.getByText("当前草稿 v4",{exact:true}).waitFor();
  await screenshot("edit-current");
  const changed = await call("getDesignSpace",{project_id});
  assert.equal(changed.state.sketches.find(item=>item.id===sketch_id).sketch.title,"来自新版草稿的编辑");
  assert.deepEqual((await call("getSketchRenderRequest",{run_id:queued.run_id,key:queued.key})).sketch,old);
  await versions.getByRole("button",{name:"查看 v1（只读）",exact:true}).click();
  await frozen.getByRole("heading",{name:"旧版矩形 · v1"}).waitFor();

  passed = true;
  console.log(JSON.stringify({passed,fixture,review:1,draft:4}));
} finally {
  if (!passed && page) await page.screenshot({path:resolve(fixture,"failure.png")}).catch(()=>{});
  await browser?.close();
  if (service.exitCode === null) service.kill();
  await stopped;
  if (!passed) console.error(logs, fixture);
  else if (!process.env.DIRECTOR_SNAPSHOT_PROOF) await rm(fixture,{recursive:true,force:true});
}
