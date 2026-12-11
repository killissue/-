import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright";
import { directorDrawCall } from "../scripts/ai-draw.mjs";

const temporary = await mkdtemp(resolve(tmpdir(), "director-script-graph-"));
const port = process.env.DIRECTOR_DRAW_PORT || "18942";
const base = "http://127.0.0.1:" + port;
const output = process.env.DIRECTOR_DRAW_PROOF;
const fixture={
  nodes:[
    {id:"bench",label:"前景椅腿",kind:"object"},{id:"cat",label:"小猫",kind:"object"},
    {id:"box",label:"纸箱",kind:"object"},{id:"girl",label:"小禾",kind:"object"},
    {id:"reach",label:"女孩伸手",kind:"beat"},{id:"retreat",label:"小猫退缩",kind:"beat"},
    {id:"clear",label:"女孩退开让路",kind:"beat"},{id:"enter",label:"猫自己走进箱子",kind:"beat"},
  ],
  edges:[
    {id:"covered",from:"bench",to:"cat",kind:"occludes",note:"先挡住身体，只露爪尖；抬灯后再露眼睛。"},
    {id:"shelter",from:"box",to:"cat",kind:"occludes",note:"箱壁挡猫身，最后留住双眼。"},
    {id:"watch",from:"girl",to:"cat",kind:"looks_at",note:"小禾盯着猫眼，伸手后停住。"},
    {id:"withdraw",from:"reach",to:"retreat",kind:"before",note:"两个动作同框，观众才能读出因果。"},
    {id:"path",from:"clear",to:"enter",kind:"before",note:"猫沿着上一场让出的路走，箱口不能反向。"},
  ],
};
const mock=resolve(temporary,"codex-fixture");
await writeFile(mock,`#!/usr/bin/env node
const fs=require("node:fs");
const flags=process.argv;
const target=flags[flags.indexOf("--output-last-message")+1];
if(!fs.readFileSync(0,"utf8").includes("小禾"))process.exit(2);
fs.writeFileSync(target,${JSON.stringify(JSON.stringify(fixture))});`,{mode:0o755});
const service = spawn(process.env.DIRECTOR_TEST_BUN || resolve("node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], {
  env: { ...process.env, DIRECTOR_PORT: port, DIRECTOR_CODEX_BIN:mock, DIRECTOR_DATA_DIR: resolve(temporary, "data"), DIRECTOR_DELIVERABLES_DIR: resolve(temporary, "deliverables") },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "", browser;
for (const stream of [service.stdout, service.stderr]) stream.on("data", chunk => logs += chunk);
let startupError;
service.once("error", error => { startupError = error; });
const exit = new Promise(done => service.once("close", done));
const call = (action, args) => directorDrawCall(action, args, base);

try {
  for (let i = 0; ; i++) {
    const health = await fetch(base + "/api/health").then(r => r.json()).catch(() => null);
    if (health?.pid === service.pid) break;
    if (i === 149 || service.exitCode !== null || startupError) throw Error("导演台启动失败\n" + (startupError ?? logs));
    await wait(100);
  }
  if (output) await mkdir(output, { recursive: true });
  const script="第一场｜雨棚下有东西\n小禾拎灯走进雨棚，轮到雨声渐轻。长椅底下，一只湿猫爪探出来，碰到水洼又缩回去。\n\n第二场｜越靠近，越退缩\n小禾蹲下，把灯降低，椅腿旁露出一双猫眼。她伸手，猫往回一缩，小禾停住。\n\n第三场｜把空地让出来\n她侧放纸箱，箱口朝猫，把灯移到一边，沿来路退开。\n\n第四场｜猫自己走过去\n小猫顺着让出的空地走进纸箱，箱口里只露出一张脸。";
  const {id:project_id}=await call("createProject",{name:"留一点距离",goal:"让观众看懂：她没有抓住猫，只是给猫留了一条路。",script});
  const design=()=>call("getDesignSpace",{project_id});
  const scenesBefore=(await design()).scenes;
  const executablePath=process.env.DIRECTOR_DRAW_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
  const page=await browser.newPage({viewport:{width:1600,height:1220}});page.setDefaultTimeout(12500);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.goto(base+"/?module=projects&project="+project_id);
  const view=page.getByRole("region",{name:"文案编辑"});
  const graph=view.getByRole("complementary",{name:"编导图谱"});
  const before=await call("getScriptRelationGraph",{project_id});assert.equal(before.status,"absent");
  await graph.getByRole("button",{name:"AI 生成图谱"}).click();
  await graph.getByText(/文稿 v1/).waitFor();
  assert.equal((await call("getScriptRelationGraph",{project_id})).graph.edges.length,5);
  assert.deepEqual((await design()).scenes,scenesBefore);
  const manuscript=view.getByRole("article",{name:"读稿正文"});
  assert.match(await manuscript.innerText(),/她侧放纸箱/);
  const geometry=async loc=>{const box=await loc.boundingBox();assert.ok(box);return box;};
  const bodyWide=await geometry(manuscript), sideWide=await geometry(graph);
  assert.ok(sideWide.x>=bodyWide.x+bodyWide.width-1,"图谱应在读稿正文右侧");
  if(output)await view.screenshot({path:resolve(output,"导演台-正文右侧编导图谱.png"),animations:"disabled"});
  await view.getByText("改稿",{exact:true}).and(view.locator(".text-editor-views span")).click();
  const editor=view.getByRole("textbox",{name:"文案正文",exact:true});
  const editWide=await geometry(editor), sideEdit=await geometry(graph);
  assert.ok(sideEdit.x>=editWide.x+editWide.width-1,"图谱应在编辑正文右侧");
  await editor.fill(script+"\n\n补一句。");
  assert.equal(await graph.getByRole("button",{name:"重新生成"}).isDisabled(),true);
  await editor.fill(script);
  await view.getByText("读稿",{exact:true}).and(view.locator(".text-editor-views span")).click();
  await page.setViewportSize({width:390,height:1000});
  const mobile=await geometry(graph), mobileBody=await geometry(manuscript);
  assert.ok(mobile.y>=mobileBody.y+mobileBody.height-1,"窄屏图谱放到正文下方");
  assert.ok(mobile.x+mobile.width<=392,"窄屏无横向溢出");
  assert.deepEqual(errors,[]);
  console.log("编导图谱：实际界面触发生成、正文右侧、窄屏顺排、未保存时禁用，视觉规划未更改（生成使用测试模型）。");
} finally {
  await browser?.close();
  service.kill();
  await exit;
  await rm(temporary, { recursive: true, force: true });
}
