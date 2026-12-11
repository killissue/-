import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright";
import { directorDrawCall } from "../scripts/ai-draw.mjs";

const temporary = await mkdtemp(resolve(tmpdir(), "director-continuity-"));
const port = process.env.DIRECTOR_DRAW_PORT || "18893";
const base = "http://127.0.0.1:" + port;
const output = process.env.DIRECTOR_DRAW_PROOF;
const service = spawn(process.env.DIRECTOR_TEST_BUN || resolve("node_modules/bun/bin/bun.exe"), ["runtime/server.ts"], {
  env: { ...process.env, DIRECTOR_PORT: port, DIRECTOR_DATA_DIR: resolve(temporary, "data"), DIRECTOR_DELIVERABLES_DIR: resolve(temporary, "deliverables") },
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
  const {id:project_id}=await call("createProject", {name:"编导关系试制",goal:"明确前后遮挡",script:"男孩在近叶后、远叶前。"});
  const read=()=>call("getDesignSpace",{project_id});
  const apply=async(operation,actor="ai")=>call("applyDesignSpace",{project_id,expected_revision:(await read()).revision,actor,operation});
  const draw=step=>apply({kind:"sketch_draw",sketch_id:"paper",session_id:"test",step});
  const initial=await read(); 
  const graph={script_version:initial.script_version,nodes:[
    {id:"near",label:"近叶",kind:"object"},{id:"actor",label:"男孩",kind:"object"},{id:"far",label:"远叶",kind:"object"},
  ],edges:[
    {id:"near_hides_actor",from:"near",to:"actor",kind:"occludes",note:"挡身体，露出脸"},
    {id:"actor_hides_far",from:"actor",to:"far",kind:"occludes"},
  ]};
  const saved=await apply({kind:"script_relation_graph",graph});
  const upstream=await call("getScriptRelationGraph",{project_id});
  assert.equal(upstream.status,"current");
  assert.equal(upstream.graph.graph_revision,saved.revision);
  const make=(id,name,x,w,fill)=>({id,name,kind:"rect",x,y:25,w,h:42,rotation:0,fill,stroke:fill,border:false,shadow:false,opacity:100,text:"",note:"",locks:{order:false,position:false,color:false}});
  await draw({phase:"begin",title:"纸片遮挡 · 关系图落实"});
  const relationStroke={phase:"stroke",label:"按文稿组织图层",step_id:"order",frame:0};
  await draw({...relationStroke,step_id:"setup",shapes:[make("near","近叶",49,23,"#b8ca61"),make("actor","男孩",29,39,"#f1bc73"),make("far","远叶",16,27,"#35796d")]});
  const reject={...relationStroke,step_id:"stale",layer_relations:[{front:"near",behind:"actor",source:{graph_revision:saved.revision+1,edge_id:"near_hides_actor"}}]};
  await assert.rejects(draw(reject),/过期/);
  await draw({...relationStroke,layer_relations:graph.edges.map(edge=>({front:edge.from,behind:edge.to,note:edge.note,source:{graph_revision:saved.revision,edge_id:edge.id}}))});
  await draw({phase:"finish"});
  const executablePath=process.env.DIRECTOR_DRAW_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1050}});page.setDefaultTimeout(12000);
  await page.goto(base+"/?module=design&designView=sketch&project="+project_id);
  const canvas=page.getByRole("region",{name:"关键帧草图"});
  const probe=canvas.getByRole("button",{name:"近叶 在 男孩 前"});
  await probe.waitFor();
  const svg=canvas.locator(".sketch-stage > svg");
  const owners=async()=>svg.evaluate(async el=>{
    const copy=el.cloneNode(true);copy.setAttribute("xmlns","http://www.w3.org/2000/svg");
    const image=new Image();
    image.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(new XMLSerializer().serializeToString(copy));
    await image.decode();
    const proof=document.createElement("canvas");proof.width=1000;proof.height=563;
    const ctx=proof.getContext("2d");ctx.drawImage(image,0,0,1000,563);
    return [350,590,450].map(x=>Array.from(ctx.getImageData(x,220,1,1).data));
  });
  // At x350 the actor must cover far; at x590 near must cover the actor; at x450 actor is clear.
  assert.deepEqual(await owners(),[[241,188,115,255],[184,202,97,255],[241,188,115,255]]);
  await probe.click();
  await canvas.getByText("已选 2 个元素", {exact:false}).waitFor();
  if(output)await page.screenshot({path:resolve(output,"relation-proof.png"),animations:"disabled"});
  await call("saveVersion",{project_id,script:"男孩走到所有叶子前。",change_reason:"测试源关系过期"});
  assert.equal((await call("getScriptRelationGraph",{project_id})).status,"stale");
  await page.reload();
  await canvas.getByText("文稿关系已有变化，需复核").first().waitFor();
  console.log("文稿关系写入 → 画布绑定 → 两处真实像素归属正确 → 选中对应层 → 改稿后提示复核");
} finally {
  await browser?.close();
  service.kill();
  await exit;
  await rm(temporary, { recursive: true, force: true });
}
