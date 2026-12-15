import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtemp, mkdir, readFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {setTimeout as wait} from "node:timers/promises";
import {chromium} from "playwright";
import {directorDrawCall,runDrawing} from "../scripts/ai-draw.mjs";
const temp=await mkdtemp(resolve(tmpdir(),"director-ai-draw-"));
const port=process.env.DIRECTOR_DRAW_PORT||"18891",base="http://127.0.0.1:"+port;
const output=process.env.DIRECTOR_DRAW_PROOF;
const spec=JSON.parse(await readFile("scripts/examples/ai-draw-lighthouse.json","utf8"));
const service=spawn(process.env.DIRECTOR_TEST_BUN||resolve("node_modules/bun/bin/bun.exe"),["runtime/server.ts"],{
 env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(temp,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(temp,"deliverables")},
 stdio:["ignore","pipe","pipe"]});
let logs="",browser;
for(const p of [service.stdout,service.stderr])p.on("data",b=>logs+=b);
const exit=new Promise(ok=>service.once("close",ok));
const call=(name,args)=>directorDrawCall(name,args,base);
try{
 for(let i=0;i<80;i++){
   const h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);
   if(h?.pid===service.pid)break;
   if(i===79||service.exitCode!==null)throw Error("导演台未启动："+logs);
   await wait(100);
 }
 const {id:project_id}=await call("createProject",{name:"AI 作画实时验证",goal:"确认逐步可见且不动人工草稿",script:"潮汐灯塔"});
 const read=()=>call("getDesignSpace",{project_id});
 const send=(step,sessionId="session-a",rev)=>read().then(v=>call("applyDesignSpace",{project_id,expected_revision:rev??v.revision,actor:"ai",operation:{kind:"sketch_draw",sketch_id:"human",session_id:sessionId,step}}));
 const original={...spec.strokes[0].shapes[0],references:{resources:[],skills:["keep-skill"]},locks:{position:true,color:false,order:true}};
 const saved={title:"潮汐灯塔｜原草图",anchor:{kind:"frame",frame:28},aspect:"wide",fps:24,frames:120,
   keyframes:[{id:"old",frame:0,background:"#192735",lockBackground:true,note:"保留原说明",shapes:[original]},
     {id:"next",frame:24,background:"#304234",lockBackground:false,note:"另一帧",shapes:[]}]};
 await call("applyDesignSpace",{project_id,expected_revision:0,operation:{kind:"sketch",sketch_id:"human",sketch:saved}});
 const binary=process.env.DIRECTOR_DRAW_BROWSER;
 browser=await chromium.launch(binary?{executablePath:binary,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1160}});
 await page.goto(base+"/?module=design&designView=sketch&project="+project_id);
 const canvas=page.getByRole("region",{name:"关键帧草图"});
 const svg=canvas.locator(".sketch-stage > svg");
 await svg.locator('[data-shape="far"]').waitFor();
 await svg.evaluate(x=>x.dataset.qa="same-original-canvas");
 if(output)await mkdir(output,{recursive:true});
 const proof=async name=>{if(output)await canvas.locator(".sketch-stage").screenshot({path:resolve(output,name+".png")});};
 await proof("inline-00");
 const begin=await send({phase:"begin"});
 await canvas.getByText(/AI 正在作画/).waitFor();
 assert.deepEqual(begin.state.sketches[0].sketch,saved);
 const first={...spec.strokes[0],shapes:spec.strokes[0].shapes.slice(1),updates:[{id:"far",changes:{fill:"#2a4651"}}],phase:"stroke",step_id:"first"};
 await assert.rejects(send({...first,shapes:[original],updates:[]}),/不能替换/);
 await assert.rejects(send({...first,updates:[{id:"far",changes:{x:2}}]}),/锁定/);
 await assert.rejects(send({...first,background:"#aaaaaa"}),/锁定/);
 await send(first);await svg.locator('[data-shape="sea"]').waitFor();await proof("inline-01");
 await send({...spec.strokes[1],phase:"stroke",step_id:"second"});await svg.locator('[data-shape="sun"]').waitFor();await proof("inline-02");
 const current=await read();
 const same=await send(first,"session-a",begin.revision);
 assert.equal(same.revision,current.revision);
 assert.deepEqual(same.state.sketches[0].sketch.keyframes[0].shapes[0],{...original,fill:"#2a4651"});
 assert.deepEqual(same.state.sketches[0].sketch.keyframes[1],saved.keyframes[1]);
 assert.deepEqual(same.state.sketches[0].sketch.anchor,saved.anchor);
 for(const [i,step] of spec.strokes.slice(2).entries())await send({...step,phase:"stroke",step_id:"step"+(i+3)});
 await svg.locator('[data-shape="title"]').waitFor();await proof("inline-03");
 await canvas.getByRole("button",{name:"停止作画"}).click();
 await canvas.getByText(/已停止作画/).waitFor();
 await assert.rejects(send({...spec.strokes[2],phase:"stroke",step_id:"blocked"}),/没有正在作画/);
 assert.equal(await svg.getAttribute("data-qa"),"same-original-canvas");
 const circle=canvas.getByRole("group",{name:"添加元素"}).getByRole("button",{name:"圆形",exact:true});
    await canvas.getByRole("button",{name:"插入元素",exact:true}).click();
 await circle.click();
 await canvas.locator(".sketch-layer-list").getByRole("button",{name:"圆形",exact:true}).waitFor();
 await canvas.getByRole("button",{name:"保存草图"}).click();
 await canvas.getByText("草图已保存",{exact:true}).waitFor();
 await runDrawing(project_id,{sketch_id:"human",strokes:[{label:"微调落日",updates:[{id:"sun",changes:{fill:"#ffd2a2"}}]}]},{base,delay:300,progress:()=>{}});
 await canvas.getByText(/作画完成/).first().waitFor();
 assert.equal((await read()).state.sketches.length,1);
 assert.equal((await read()).state.sketches[0].sketch.keyframes[0].shapes.find(s=>s.id==="sun").fill,"#ffd2a2");
 assert.equal(await svg.getAttribute("data-qa"),"same-original-canvas");
 assert.equal(await page.getByText("打开草图继续编辑").count(),0);
 console.log("同一 SVG 实测通过：原图微调、增量新增、保留绑定和非目标帧、停止、去重、无需接手便可继续手动编辑。");
}finally{if(browser)await browser.close();service.kill();await exit;await rm(temp,{recursive:true,force:true});}
