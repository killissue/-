// Run with Bun, existing Chromium and built client. Real isolated HTTP service;
// the model executable is an explicit controlled fixture, not a live model.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdir,writeFile,readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {manuscript,graphContent,progressionContent,shots} from "../examples/semantic-preprocess/sample.mts";
import {preprocessCandidateSchema} from "../shared/semantic-preprocess.ts";
const root=process.cwd(),out=resolve(process.argv[2]??"work/semantic-preprocess-ui"),port=Number(process.env.PREPROCESS_BROWSER_PORT??18948),base="http://127.0.0.1:"+port;
await mkdir(out,{recursive:false});
const mock=resolve(out,"codex-test-model.cjs");
const skeleton=progressionContent({basis:{script_version:1,use_graph:false},graph:null});
await writeFile(mock,`#!/usr/bin/env node
const fs=require("node:fs");
const t=fs.readFileSync(0,"utf8"), c=JSON.parse(t.trim().split("\\n").at(-1));
const graph= ${JSON.stringify(graphContent(1))};
const progress= ${JSON.stringify(skeleton)};
let result;
if(c.skill.slug==="preprocess-relation-graph"){if(!c.skill.guidance.includes("不指定帧"))process.exit(3);graph.graph.script_version=c.basis.script_version;result=graph;}
else if(c.skill.slug==="preprocess-story-progression"){if(!c.skill.guidance.includes("状态 requires"))process.exit(4);progress.track.script_version=c.basis.script_version;if(c.basis.use_graph){progress.track.graph_revision=c.graph.graph_revision;progress.track.track.objects=progress.track.track.objects.map(o=>({...o,graph_node:o.id}));}result=progress;}
else process.exit(9);
fs.writeFileSync(process.argv[process.argv.indexOf("--output-last-message")+1],JSON.stringify(result));
`,{mode:0o755});
const child=spawn(process.execPath,["runtime/server.ts"],{cwd:root,env:{...process.env,DIRECTOR_PORT:String(port),DIRECTOR_CODEX_BIN:mock,DIRECTOR_DATA_DIR:resolve(out,"data"),DIRECTOR_DELIVERABLES_DIR:resolve(out,"deliverables")},stdio:["ignore","pipe","pipe"]});
let logs="",browser;child.stdout.on("data",b=>logs+=b);child.stderr.on("data",b=>logs+=b);
async function post(path,body){const r=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const j=await r.json();assert.ok(j.ok,j.error);return j.data}
const call=(action,args={})=>post("/actions",{action,args});
const api=body=>post("/api/semantic-preprocess",body);
const save=async(name,content)=>writeFile(resolve(out,name),JSON.stringify(content,null,2));
try{
 for(let i=0;i<160;i++){const h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(h?.pid===child.pid)break;if(i===159||child.exitCode!==null)throw Error("server not ready "+logs);await delay(100)}
 const {id:project_id}=await call("createProject",{name:"给春天开一扇门 · 双预处理验证",goal:"测试两项独立技能，保留正文",script:manuscript,keyword_hints:false});
 browser=await chromium.launch({headless:true,executablePath:process.env.DIRECTOR_DEBUG_BROWSER,args:["--no-sandbox"]});
 const page=await browser.newPage({viewport:{width:1440,height:960}});page.setDefaultTimeout(12000);
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base+"/?module=projects&project="+project_id);
 const graph=page.getByRole("complementary",{name:"编导图谱"}),gp=graph.locator(".semantic-preprocess");
 await gp.locator("summary").first().click();
 await gp.getByRole("button",{name:"AI 生成候选",exact:true}).click();
 const graphCandidate=gp.getByRole("region",{name:"预处理候选"});
 await graphCandidate.waitFor();
 assert.equal((await call("getScriptRelationGraph",{project_id})).status,"absent");
 assert.equal((await call("listScenes",{project_id})).scenes.length,0);
 await page.screenshot({path:resolve(out,"graph-candidate.png")});
 const storedGraphContext=(await api({op:"context",project_id,stage:"graph"})).context;
 await save("graph-context.json",storedGraphContext);
 const dl=page.waitForEvent("download");await graphCandidate.getByRole("button",{name:"下载候选及依据"}).click();await (await dl).saveAs(resolve(out,"graph-candidate.json"));
 await graphCandidate.getByRole("button",{name:"确认应用候选"}).click();
 await graph.getByText(/文稿 v1/).waitFor();
 const accepted=(await call("getScriptRelationGraph",{project_id}));
 assert.equal(accepted.status,"current");assert.equal(accepted.graph.nodes.length,12);assert.equal(accepted.graph.edges.length,9);
 assert.equal((await call("getProject",{id:project_id})).versions[0].script,manuscript);
 // Stage two needs only an authored clock; graph use is explicit and can be disabled.
 await call("setProjectFps",{project_id,fps:24});for(const s of shots())await call("upsertScene",{project_id,slug:s.id,title:s.label,intent:s.label,dur_frames:s.frames});
 await page.goto(base+"/?module=design&project="+project_id+"&designView=events");
 const ep=page.locator(".story-event-panel .semantic-preprocess");
 await ep.locator("summary").first().click();
 assert.equal(await ep.getByRole("checkbox",{name:/沿用当前关系图谱/}).isChecked(),true);
 await ep.getByRole("button",{name:"AI 生成候选",exact:true}).click();
 const ec=ep.getByRole("region",{name:"预处理候选"});await ec.waitFor();
 assert.equal((await call("getDesignSpace",{project_id})).state.story_event_track,undefined);
 await ec.getByText(/1 项待确认假设/).waitFor();
 await ec.getByText(/所有依据与假设/).click();
 await page.screenshot({path:resolve(out,"progression-candidate.png")});
 const linkedContext=(await api({op:"context",project_id,stage:"progression",use_graph:true})).context;
 await save("linked-context.json",linkedContext);
 const dl2=page.waitForEvent("download");await ec.getByRole("button",{name:"下载候选及依据"}).click();await (await dl2).saveAs(resolve(out,"linked-candidate.json"));
 await ec.getByRole("button",{name:"确认应用候选"}).click();
 await page.locator(".story-event-info").getByText("16 事件",{exact:true}).waitFor();
 const final=await call("getDesignSpace",{project_id});
 assert.equal(final.story_event_status.state,"current");
 assert.equal(final.state.story_event_track.graph_revision,accepted.graph.graph_revision);
 await page.screenshot({path:resolve(out,"native-event-track.png")});
 // Independently use external AI context/import without any relation graph.
 const {id:independent}=await call("createProject",{name:"外部 AI 独立推进",goal:"同样的规则、无图谱",script:manuscript,keyword_hints:false});
 await call("setProjectFps",{project_id:independent,fps:24});for(const s of shots())await call("upsertScene",{project_id:independent,slug:s.id,title:s.label,intent:s.label,dur_frames:s.frames});
 const independentCtx=(await api({op:"context",project_id:independent,stage:"progression",use_graph:false})).context;
 const external=preprocessCandidateSchema.parse({schema:"forma-preprocess-candidate/v1",stage:"progression",basis:independentCtx.basis,...progressionContent(independentCtx)});
 await save("external-context.json",independentCtx);await save("external-candidate.json",external);
 await page.goto(base+"/?module=design&project="+independent+"&designView=events");
 const np=page.locator(".story-event-panel .semantic-preprocess");
 await np.locator("summary").first().click();
 const control=np.getByRole("checkbox",{name:/沿用当前关系图谱/});assert.equal(await control.isChecked(),false);
 await np.locator("input[type=file]").setInputFiles(resolve(out,"external-candidate.json"));
 await np.getByRole("region",{name:"预处理候选"}).waitFor();
 await np.getByRole("button",{name:"确认应用候选"}).click();
 await page.locator(".story-event-info").getByText("16 事件",{exact:true}).waitFor();
 assert.equal((await call("getScriptRelationGraph",{project_id:independent})).status,"absent");
 assert.equal((await call("getDesignSpace",{project_id:independent})).state.story_event_track.graph_revision,undefined);
 await page.setViewportSize({width:390,height:844});
 await np.locator("summary").first().click();
 const box=await np.boundingBox();assert.ok(box&&box.x+box.width<=392,JSON.stringify(box));
 await page.screenshot({path:resolve(out,"mobile-preprocess.png")});
 assert.deepEqual(errors,[]);
 await save("ui-evidence.json",{project_id,independent,graphNodes:12,graphEdges:9,events:16,graphNoClock:true,graphBeforeConfirmationAbsent:true,eventBeforeConfirmationAbsent:true,externalImportIndependent:true,modelTest:"controlled fixture used; no live model claim",mobileNoPanelOverflow:true,pageErrors:errors});
 console.log("PASS graph / progression / external import / manual confirmation / mobile; native state was unchanged before confirmation");
}finally{await browser?.close();child.kill();await writeFile(resolve(out,"service.log"),logs)}
